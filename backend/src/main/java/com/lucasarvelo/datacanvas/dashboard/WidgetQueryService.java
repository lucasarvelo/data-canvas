package com.lucasarvelo.datacanvas.dashboard;

import com.lucasarvelo.datacanvas.config.ApiException;
import com.lucasarvelo.datacanvas.dataset.ColumnDef;
import com.lucasarvelo.datacanvas.dataset.DatasetSummary;
import com.lucasarvelo.datacanvas.dataset.DatasetRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

/**
 * Computes widget data directly in PostgreSQL over dataset_rows.data (JSONB).
 *
 * Safety boundary: every column name used in SQL comes from the dataset's validated
 * columns_json schema (checked at widget create/update time and re-checked here), and every
 * filter/limit value is bound as a JDBC parameter. Column identifiers are quoted/escaped as
 * literals; no request-supplied SQL fragment is ever concatenated unvalidated.
 */
@Service
public class WidgetQueryService {

    private static final Logger log = LoggerFactory.getLogger(WidgetQueryService.class);
    private static final String BLANK_DIMENSION = "(blank)";

    private final JdbcClient jdbc;
    private final DashboardRepository dashboardRepository;
    private final DatasetRepository datasetRepository;

    public WidgetQueryService(JdbcClient jdbc, DashboardRepository dashboardRepository, DatasetRepository datasetRepository) {
        this.jdbc = jdbc;
        this.dashboardRepository = dashboardRepository;
        this.datasetRepository = datasetRepository;
    }

    public DashboardData getDashboardData(UUID dashboardId) {
        if (!dashboardRepository.exists(dashboardId)) {
            throw ApiException.notFound("dashboard_not_found", "Dashboard not found.");
        }
        List<Widget> widgets = dashboardRepository.findWidgets(dashboardId);
        Map<UUID, Optional<List<ColumnDef>>> columnsCache = new HashMap<>();
        List<WidgetData> results = new ArrayList<>(widgets.size());
        for (Widget widget : widgets) {
            try {
                List<ColumnDef> columns = columnsCache
                        .computeIfAbsent(widget.datasetId(), id -> datasetRepository.findById(id)
                                .map(DatasetSummary::columns))
                        .orElse(null);
                if (columns == null) {
                    results.add(WidgetData.error(widget.id(), widget.chartType(), "The widget's dataset no longer exists."));
                    continue;
                }
                results.add(compute(widget, columns));
            } catch (Exception e) {
                log.warn("Widget {} ({}) could not be computed: {}", widget.id(), widget.chartType(), e.toString());
                results.add(WidgetData.error(widget.id(), widget.chartType(),
                        "This widget could not be computed. Check its configuration."));
            }
        }
        return new DashboardData(dashboardId, results);
    }

    private WidgetData compute(Widget widget, List<ColumnDef> columns) {
        WidgetConfig config = widget.config();
        if (config == null) {
            return WidgetData.error(widget.id(), widget.chartType(), "Widget configuration is missing.");
        }
        return switch (widget.chartType()) {
            case "KPI" -> computeKpi(widget, config, columns);
            case "TABLE" -> computeTable(widget, config, columns);
            case "BAR", "LINE", "AREA", "PIE" -> computeChart(widget, config, columns);
            default -> WidgetData.error(widget.id(), widget.chartType(), "Unsupported chart type.");
        };
    }

    // ------------------------------------------------------------ chart

    private WidgetData computeChart(Widget widget, WidgetConfig config, List<ColumnDef> columns) {
        Map<String, ColumnDef> byName = indexColumns(columns);
        if (config.dimension() == null || !byName.containsKey(config.dimension())) {
            throw new IllegalStateException("Missing dimension column");
        }
        if (config.metrics() == null || config.metrics().isEmpty()) {
            throw new IllegalStateException("Missing metrics");
        }
        List<WidgetConfig.Metric> metrics = config.metrics();

        Where where = buildWhere(widget, byName);
        StringBuilder sql = new StringBuilder("SELECT COALESCE(data ->> '")
                .append(literal(config.dimension()))
                .append("', '").append(BLANK_DIMENSION).append("') AS dimension");
        for (int i = 0; i < metrics.size(); i++) {
            sql.append(", ").append(metricSql(metrics.get(i), byName)).append(" AS m").append(i);
        }
        sql.append(" FROM dataset_rows ").append(where.sql).append(" GROUP BY 1 ORDER BY ");

        String target;
        String direction;
        int limit = config.limit() != null ? config.limit() : 10;
        if (config.sort() != null) {
            if ("dimension".equals(config.sort().by())) {
                target = "dimension";
            } else {
                target = metricAlias(metrics, config.sort().by());
            }
            direction = "desc".equalsIgnoreCase(config.sort().direction()) ? "DESC" : "ASC";
        } else if ("LINE".equals(widget.chartType()) || "AREA".equals(widget.chartType())) {
            target = "dimension";
            direction = "ASC";
        } else {
            target = "m0";
            direction = "DESC";
        }
        sql.append(target).append(' ').append(direction).append(" NULLS LAST LIMIT :limit");

        List<String> labels = new ArrayList<>();
        List<List<Number>> seriesValues = new ArrayList<>();
        for (int i = 0; i < metrics.size(); i++) {
            seriesValues.add(new ArrayList<>());
        }
        JdbcClient.StatementSpec spec = jdbc.sql(sql.toString()).params(where.params);
        spec = spec.param("limit", limit);
        spec.query((rs, rowNum) -> {
            labels.add(rs.getString(1));
            for (int i = 0; i < metrics.size(); i++) {
                seriesValues.get(i).add(normalizeNumber(rs.getBigDecimal(i + 2)));
            }
            return null;
        }).list();

        List<WidgetData.Series> series = new ArrayList<>();
        for (int i = 0; i < metrics.size(); i++) {
            WidgetConfig.Metric metric = metrics.get(i);
            String name = metric.label() != null && !metric.label().isBlank() ? metric.label() : metric.key();
            series.add(new WidgetData.Series(metric.key(), name, seriesValues.get(i)));
        }
        return new WidgetData(widget.id(), widget.chartType(), labels, series, null, null, null, null, null);
    }

    // ------------------------------------------------------------ KPI

    private WidgetData computeKpi(Widget widget, WidgetConfig config, List<ColumnDef> columns) {
        Map<String, ColumnDef> byName = indexColumns(columns);
        if (config.metrics() == null || config.metrics().isEmpty()) {
            throw new IllegalStateException("Missing metric");
        }
        WidgetConfig.Metric metric = config.metrics().get(0);
        Where where = buildWhere(widget, byName);
        String sql = "SELECT " + metricSql(metric, byName) + " FROM dataset_rows " + where.sql;
        BigDecimal raw = jdbc.sql(sql).params(where.params)
                .query((rs, rowNum) -> rs.getBigDecimal(1))
                .optional()
                .orElse(null);
        String label = metric.label() != null && !metric.label().isBlank() ? metric.label() : metric.key();
        return new WidgetData(widget.id(), "KPI", null, null,
                new WidgetData.Kpi(normalizeNumber(raw), label), null, null, null, null);
    }

    // ------------------------------------------------------------ table

    private WidgetData computeTable(Widget widget, WidgetConfig config, List<ColumnDef> columns) {
        Map<String, ColumnDef> byName = indexColumns(columns);
        List<String> selected = config.tableColumns() != null && !config.tableColumns().isEmpty()
                ? config.tableColumns()
                : columns.stream().map(ColumnDef::name).toList();
        if (selected.isEmpty()) {
            throw new IllegalStateException("No table columns");
        }
        for (String col : selected) {
            if (!byName.containsKey(col)) {
                throw new IllegalStateException("Unknown table column: " + col);
            }
        }

        Where where = buildWhere(widget, byName);
        int limit = config.limit() != null ? config.limit() : 25;

        long total = jdbc.sql("SELECT count(*) FROM dataset_rows " + where.sql)
                .params(where.params)
                .query(Long.class)
                .single();

        StringBuilder sql = new StringBuilder("SELECT ");
        for (int i = 0; i < selected.size(); i++) {
            if (i > 0) {
                sql.append(", ");
            }
            ColumnDef col = byName.get(selected.get(i));
            sql.append(columnSql(col)).append(" AS ").append(quoteIdentifier(col.name()));
        }
        sql.append(" FROM dataset_rows ").append(where.sql).append(" ORDER BY ");
        if (config.sort() != null) {
            ColumnDef sortColumn;
            if ("dimension".equals(config.sort().by())) {
                sortColumn = config.dimension() == null ? null : byName.get(config.dimension());
                if (sortColumn == null) {
                    throw new IllegalStateException("Unknown dimension for table sort");
                }
            } else {
                sortColumn = byName.get(config.sort().by());
                if (sortColumn == null) {
                    throw new IllegalStateException("Unknown sort column for table");
                }
            }
            String direction = "desc".equalsIgnoreCase(config.sort().direction()) ? "DESC" : "ASC";
            sql.append(columnSql(sortColumn)).append(' ').append(direction).append(" NULLS LAST");
        } else {
            sql.append("row_index ASC");
        }
        sql.append(" LIMIT :limit");

        List<Map<String, Object>> rows = new ArrayList<>();
        JdbcClient.StatementSpec spec = jdbc.sql(sql.toString()).params(where.params).param("limit", limit);
        spec.query((rs, rowNum) -> {
            Map<String, Object> row = new LinkedHashMap<>();
            for (int i = 0; i < selected.size(); i++) {
                Object value = rs.getObject(i + 1);
                if (value instanceof BigDecimal bd) {
                    value = normalizeNumber(bd);
                }
                row.put(selected.get(i), value);
            }
            rows.add(row);
            return null;
        }).list();

        return new WidgetData(widget.id(), "TABLE", null, null, null, selected, rows, total, null);
    }

    // ------------------------------------------------------------ SQL helpers

    private record Where(String sql, Map<String, Object> params) {
    }

    private Where buildWhere(Widget widget, Map<String, ColumnDef> byName) {
        StringBuilder sql = new StringBuilder("WHERE dataset_id = :datasetId");
        Map<String, Object> params = new LinkedHashMap<>();
        params.put("datasetId", widget.datasetId());
        WidgetConfig config = widget.config();
        if (config.filters() != null) {
            int index = 0;
            for (WidgetConfig.Filter filter : config.filters()) {
                ColumnDef column = filter.column() == null ? null : byName.get(filter.column());
                if (column == null) {
                    throw new IllegalStateException("Unknown filter column");
                }
                String param = "p" + index++;
                sql.append(" AND ").append(filterSql(column, filter, param, params));
            }
        }
        return new Where(sql.toString(), params);
    }

    private String filterSql(ColumnDef column, WidgetConfig.Filter filter, String param, Map<String, Object> params) {
        String operator = filter.operator() == null ? "" : filter.operator().toLowerCase(Locale.ROOT);
        if ("contains".equals(operator)) {
            if (!"string".equals(column.type())) {
                throw new IllegalStateException("contains filter requires a string column");
            }
            params.put(param, "%" + escapeLike(String.valueOf(filter.value())) + "%");
            return "(" + textExpr(column.name()) + ") ILIKE :" + param + " ESCAPE '\\'";
        }
        String sqlOp = switch (operator) {
            case "eq" -> "=";
            case "neq" -> "<>";
            case "gt" -> ">";
            case "gte" -> ">=";
            case "lt" -> "<";
            case "lte" -> "<=";
            default -> throw new IllegalStateException("Unsupported filter operator: " + operator);
        };
        switch (column.type()) {
            case "number" -> {
                params.put(param, asBigDecimal(filter.value()));
                return numericExpr(column.name()) + " " + sqlOp + " CAST(:" + param + " AS numeric)";
            }
            case "boolean" -> {
                if (!"eq".equals(operator) && !"neq".equals(operator)) {
                    throw new IllegalStateException("Boolean filters only support eq/neq");
                }
                params.put(param, asBoolean(filter.value()));
                return "NULLIF(" + textExpr(column.name()) + ", '')::boolean " + sqlOp + " CAST(:" + param + " AS boolean)";
            }
            default -> {
                // string and date columns compare lexicographically on ISO dates
                params.put(param, String.valueOf(filter.value()));
                return textExpr(column.name()) + " " + sqlOp + " :" + param;
            }
        }
    }

    private String metricSql(WidgetConfig.Metric metric, Map<String, ColumnDef> byName) {
        String agg = metric.aggregation() == null ? "" : metric.aggregation().toLowerCase(Locale.ROOT);
        if ("count".equals(agg)) {
            return "COUNT(*)";
        }
        ColumnDef column = metric.column() == null ? null : byName.get(metric.column());
        if (column == null || !"number".equals(column.type())) {
            throw new IllegalStateException("Aggregation requires a numeric column");
        }
        String expr = numericExpr(column.name());
        return switch (agg) {
            case "sum" -> "SUM(" + expr + ")";
            case "avg" -> "AVG(" + expr + ")";
            case "min" -> "MIN(" + expr + ")";
            case "max" -> "MAX(" + expr + ")";
            default -> throw new IllegalStateException("Unsupported aggregation: " + agg);
        };
    }

    private String columnSql(ColumnDef column) {
        return switch (column.type()) {
            case "number" -> numericExpr(column.name());
            case "boolean" -> "NULLIF(" + textExpr(column.name()) + ", '')::boolean";
            default -> textExpr(column.name());
        };
    }

    private String textExpr(String column) {
        return "data ->> '" + literal(column) + "'";
    }

    private String numericExpr(String column) {
        return "NULLIF(" + textExpr(column) + ", '')::numeric";
    }

    private String metricAlias(List<WidgetConfig.Metric> metrics, String key) {
        for (int i = 0; i < metrics.size(); i++) {
            if (metrics.get(i).key() != null && metrics.get(i).key().equals(key)) {
                return "m" + i;
            }
        }
        throw new IllegalStateException("Unknown sort metric: " + key);
    }

    private Map<String, ColumnDef> indexColumns(List<ColumnDef> columns) {
        Map<String, ColumnDef> byName = new LinkedHashMap<>();
        for (ColumnDef column : columns) {
            byName.put(column.name(), column);
        }
        return byName;
    }

    private static String literal(String value) {
        return value.replace("'", "''");
    }

    private static String quoteIdentifier(String value) {
        return "\"" + value.replace("\"", "\"\"") + "\"";
    }

    private static String escapeLike(String value) {
        return value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_");
    }

    private static BigDecimal asBigDecimal(Object value) {
        if (value instanceof BigDecimal bd) {
            return bd;
        }
        if (value instanceof Number n) {
            return new BigDecimal(n.toString());
        }
        return new BigDecimal(String.valueOf(value));
    }

    private static Boolean asBoolean(Object value) {
        if (value instanceof Boolean b) {
            return b;
        }
        return Boolean.parseBoolean(String.valueOf(value));
    }

    static Number normalizeNumber(BigDecimal value) {
        if (value == null) {
            return null;
        }
        BigDecimal stripped = value.stripTrailingZeros();
        if (stripped.compareTo(BigDecimal.ZERO) == 0) {
            return 0L;
        }
        if (stripped.scale() <= 0 && stripped.precision() - stripped.scale() <= 18) {
            return stripped.longValueExact();
        }
        return stripped;
    }
}
