package com.lucasarvelo.datacanvas.dashboard;

import com.fasterxml.jackson.databind.JsonNode;
import com.lucasarvelo.datacanvas.dataset.ColumnDef;
import org.springframework.stereotype.Component;

import java.time.LocalDate;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/**
 * Validates widget configuration against the dataset schema. Column names are checked
 * against columns_json before any SQL is built, so the query layer never interpolates
 * user-supplied identifiers that are not part of the dataset schema.
 */
@Component
public class WidgetConfigValidator {

    public static final Set<String> CHART_TYPES = Set.of("BAR", "LINE", "AREA", "PIE", "KPI", "TABLE");
    private static final Set<String> AGGREGATIONS = Set.of("count", "sum", "avg", "min", "max");
    private static final Set<String> OPERATORS = Set.of("eq", "neq", "gt", "gte", "lt", "lte", "contains");
    private static final Set<String> CONFIG_FIELDS = Set.of("dimension", "metrics", "filters", "sort", "limit", "tableColumns");
    private static final Set<String> METRIC_FIELDS = Set.of("key", "label", "column", "aggregation");
    private static final Set<String> FILTER_FIELDS = Set.of("column", "operator", "value");
    private static final Set<String> SORT_FIELDS = Set.of("by", "direction");
    private static final int MAX_METRICS = 5;
    private static final int MAX_FILTERS = 10;

    public boolean isChartType(String chartType) {
        return chartType != null && CHART_TYPES.contains(chartType);
    }

    /**
     * Validates the config node, appending problems to {@code errors} keyed as config.* paths.
     * The returned config is only safe to persist/query when {@code errors} stays empty.
     */
    public WidgetConfig validate(JsonNode node, String chartType, List<ColumnDef> columns, Map<String, String> errors) {
        Map<String, ColumnDef> byName = new LinkedHashMap<>();
        for (ColumnDef c : columns) {
            byName.put(c.name(), c);
        }
        if (node == null || node.isNull() || !node.isObject()) {
            errors.put("config", "Widget config must be a JSON object.");
            return null;
        }
        node.fieldNames().forEachRemaining(field -> {
            if (!CONFIG_FIELDS.contains(field)) {
                errors.put("config." + field, "Unknown config field '" + field + "'.");
            }
        });
        boolean isTable = "TABLE".equals(chartType);
        boolean isKpi = "KPI".equals(chartType);

        // ---- dimension
        String dimension = null;
        JsonNode dimNode = node.get("dimension");
        if (dimNode != null && !dimNode.isNull()) {
            String dim = text(dimNode);
            if (dim == null) {
                errors.put("config.dimension", "Dimension must be a column name.");
            } else if (!byName.containsKey(dim)) {
                errors.put("config.dimension", "Column '" + dim + "' does not exist in this dataset.");
            } else if (isKpi) {
                errors.put("config.dimension", "KPI widgets do not use a dimension.");
            } else {
                dimension = dim;
            }
        } else if (!isTable && !isKpi) {
            errors.put("config.dimension", "A dimension column is required for " + chartType + " charts.");
        }

        // ---- metrics
        List<WidgetConfig.Metric> metrics = new ArrayList<>();
        JsonNode metricsNode = node.get("metrics");
        if (isTable) {
            boolean present = metricsNode != null && !metricsNode.isNull();
            boolean emptyArray = present && metricsNode.isArray() && metricsNode.isEmpty();
            if (present && !emptyArray) {
                errors.put("config.metrics", "Table widgets do not use metrics.");
            }
        } else {
            if (metricsNode == null || metricsNode.isNull()) {
                errors.put("config.metrics", "At least one metric is required.");
            } else if (!metricsNode.isArray()) {
                errors.put("config.metrics", "Metrics must be an array.");
            } else if (metricsNode.isEmpty()) {
                errors.put("config.metrics", "At least one metric is required.");
            } else if (metricsNode.size() > MAX_METRICS) {
                errors.put("config.metrics", "At most " + MAX_METRICS + " metrics are supported.");
            } else {
                Set<String> keys = new HashSet<>();
                for (int i = 0; i < metricsNode.size(); i++) {
                    JsonNode m = metricsNode.get(i);
                    String path = "config.metrics[" + i + "]";
                    if (m == null || !m.isObject()) {
                        errors.put(path, "Metric must be an object.");
                        continue;
                    }
                    final String p = path;
                    m.fieldNames().forEachRemaining(field -> {
                        if (!METRIC_FIELDS.contains(field)) {
                            errors.put(p + "." + field, "Unknown metric field '" + field + "'.");
                        }
                    });
                    boolean ok = true;
                    String key = text(m.get("key"));
                    if (key == null || !key.matches("[A-Za-z][A-Za-z0-9_]{0,39}")) {
                        errors.put(path + ".key", "Metric key must start with a letter and use only letters, digits or underscores (max 40 characters).");
                        ok = false;
                    } else if (!keys.add(key)) {
                        errors.put(path + ".key", "Metric keys must be unique within a widget.");
                        ok = false;
                    }
                    String label = text(m.get("label"));
                    if (label == null || label.length() > 80) {
                        errors.put(path + ".label", "Metric label is required (max 80 characters).");
                        ok = false;
                    }
                    String agg = text(m.get("aggregation"));
                    agg = agg == null ? null : agg.toLowerCase(Locale.ROOT);
                    if (agg == null || !AGGREGATIONS.contains(agg)) {
                        errors.put(path + ".aggregation", "Aggregation must be one of count, sum, avg, min, max.");
                        ok = false;
                        agg = null;
                    }
                    String column = text(m.get("column"));
                    if (agg != null) {
                        if ("count".equals(agg)) {
                            if (column != null && !byName.containsKey(column)) {
                                errors.put(path + ".column", "Column '" + column + "' does not exist in this dataset.");
                                ok = false;
                            }
                        } else {
                            if (column == null) {
                                errors.put(path + ".column", agg + " requires a numeric column.");
                                ok = false;
                            } else {
                                ColumnDef cd = byName.get(column);
                                if (cd == null) {
                                    errors.put(path + ".column", "Column '" + column + "' does not exist in this dataset.");
                                    ok = false;
                                } else if (!"number".equals(cd.type())) {
                                    errors.put(path + ".column", agg + " requires a numeric column; '" + column + "' is " + cd.type() + ".");
                                    ok = false;
                                }
                            }
                        }
                    }
                    if (ok && key != null && label != null && agg != null) {
                        metrics.add(new WidgetConfig.Metric(key, label, column, agg));
                    }
                }
            }
        }

        // ---- tableColumns
        List<String> tableColumns = null;
        JsonNode tcNode = node.get("tableColumns");
        if (tcNode != null && !tcNode.isNull()) {
            if (!isTable) {
                boolean emptyArray = tcNode.isArray() && tcNode.isEmpty();
                if (!emptyArray) {
                    errors.put("config.tableColumns", "tableColumns is only supported for TABLE widgets.");
                }
            } else if (!tcNode.isArray()) {
                errors.put("config.tableColumns", "tableColumns must be an array of column names.");
            } else {
                List<String> selected = new ArrayList<>();
                Set<String> seen = new HashSet<>();
                boolean ok = true;
                for (int i = 0; i < tcNode.size(); i++) {
                    String col = text(tcNode.get(i));
                    String path = "config.tableColumns[" + i + "]";
                    if (col == null) {
                        errors.put(path, "Column name is required.");
                        ok = false;
                    } else if (!byName.containsKey(col)) {
                        errors.put(path, "Column '" + col + "' does not exist in this dataset.");
                        ok = false;
                    } else if (!seen.add(col)) {
                        errors.put(path, "Column '" + col + "' is listed more than once.");
                        ok = false;
                    } else {
                        selected.add(col);
                    }
                }
                if (ok && !selected.isEmpty()) {
                    tableColumns = selected;
                }
            }
        }

        // ---- filters
        List<WidgetConfig.Filter> filters = new ArrayList<>();
        JsonNode filtersNode = node.get("filters");
        if (filtersNode != null && !filtersNode.isNull()) {
            if (!filtersNode.isArray()) {
                errors.put("config.filters", "Filters must be an array.");
            } else if (filtersNode.size() > MAX_FILTERS) {
                errors.put("config.filters", "At most " + MAX_FILTERS + " filters are supported.");
            } else {
                for (int i = 0; i < filtersNode.size(); i++) {
                    JsonNode f = filtersNode.get(i);
                    String path = "config.filters[" + i + "]";
                    if (f == null || !f.isObject()) {
                        errors.put(path, "Filter must be an object.");
                        continue;
                    }
                    final String p = path;
                    f.fieldNames().forEachRemaining(field -> {
                        if (!FILTER_FIELDS.contains(field)) {
                            errors.put(p + "." + field, "Unknown filter field '" + field + "'.");
                        }
                    });
                    boolean ok = true;
                    String col = text(f.get("column"));
                    ColumnDef cd = null;
                    if (col == null) {
                        errors.put(path + ".column", "Filter column is required.");
                        ok = false;
                    } else if (!byName.containsKey(col)) {
                        errors.put(path + ".column", "Column '" + col + "' does not exist in this dataset.");
                        ok = false;
                    } else {
                        cd = byName.get(col);
                    }
                    String op = text(f.get("operator"));
                    op = op == null ? null : op.toLowerCase(Locale.ROOT);
                    if (op == null || !OPERATORS.contains(op)) {
                        errors.put(path + ".operator", "Operator must be one of eq, neq, gt, gte, lt, lte, contains.");
                        ok = false;
                        op = null;
                    }
                    JsonNode valueNode = f.get("value");
                    if (valueNode == null || valueNode.isNull()) {
                        errors.put(path + ".value", "Filter value is required.");
                        ok = false;
                    } else if (cd != null && op != null) {
                        String msg = validateFilterValue(cd, op, valueNode);
                        if (msg != null) {
                            if (msg.startsWith("operator:")) {
                                errors.put(path + ".operator", msg.substring("operator:".length()));
                            } else {
                                errors.put(path + ".value", msg);
                            }
                            ok = false;
                        }
                    }
                    if (ok && col != null && op != null && cd != null) {
                        filters.add(new WidgetConfig.Filter(col, op, filterValue(cd, op, valueNode)));
                    }
                }
            }
        }

        // ---- sort
        WidgetConfig.Sort sort = null;
        JsonNode sortNode = node.get("sort");
        if (sortNode != null && !sortNode.isNull()) {
            if (isKpi) {
                errors.put("config.sort", "KPI widgets do not support sorting.");
            } else if (!sortNode.isObject()) {
                errors.put("config.sort", "Sort must be an object with 'by' and 'direction'.");
            } else {
                sortNode.fieldNames().forEachRemaining(field -> {
                    if (!SORT_FIELDS.contains(field)) {
                        errors.put("config.sort." + field, "Unknown sort field '" + field + "'.");
                    }
                });
                boolean ok = true;
                String by = text(sortNode.get("by"));
                String direction = text(sortNode.get("direction"));
                direction = direction == null ? null : direction.toLowerCase(Locale.ROOT);
                if (by == null) {
                    errors.put("config.sort.by", "Sort target is required.");
                    ok = false;
                }
                if (direction == null || !(direction.equals("asc") || direction.equals("desc"))) {
                    errors.put("config.sort.direction", "Direction must be asc or desc.");
                    ok = false;
                }
                if (by != null) {
                    if ("dimension".equals(by)) {
                        if (dimension == null && !errors.containsKey("config.dimension")) {
                            errors.put("config.sort.by", "Sorting by dimension requires a valid dimension column.");
                            ok = false;
                        } else if (dimension == null) {
                            ok = false;
                        }
                    } else if (isTable) {
                        List<String> selectable = tableColumns != null ? tableColumns
                                : columns.stream().map(ColumnDef::name).toList();
                        if (!selectable.contains(by)) {
                            errors.put("config.sort.by", "Sort column '" + by + "' must be one of the table columns.");
                            ok = false;
                        }
                    } else if (metrics.stream().noneMatch(m -> m.key().equals(by))) {
                        errors.put("config.sort.by", "Sort must be 'dimension' or one of the metric keys.");
                        ok = false;
                    }
                }
                if (ok && by != null && direction != null) {
                    sort = new WidgetConfig.Sort(by, direction);
                }
            }
        }

        // ---- limit
        Integer limit = null;
        JsonNode limitNode = node.get("limit");
        if (limitNode != null && !limitNode.isNull()) {
            if (isKpi) {
                errors.put("config.limit", "KPI widgets do not support a limit.");
            } else if (!limitNode.isIntegralNumber() || !limitNode.canConvertToInt()) {
                errors.put("config.limit", "Limit must be an integer.");
            } else {
                int value = limitNode.intValue();
                int max = isTable ? 100 : 50;
                if (value < 1 || value > max) {
                    errors.put("config.limit", "Limit must be between 1 and " + max + ".");
                } else {
                    limit = value;
                }
            }
        }

        return new WidgetConfig(dimension, metrics, filters, sort, limit, tableColumns);
    }

    /**
     * Returns null when valid, otherwise an error message. Messages prefixed with "operator:"
     * belong to the operator field.
     */
    private String validateFilterValue(ColumnDef col, String op, JsonNode value) {
        String type = col.type();
        if ("contains".equals(op)) {
            if (!"string".equals(type)) {
                return "operator:contains is only supported on string columns; '" + col.name() + "' is " + type + ".";
            }
            if (!value.isTextual()) {
                return "contains requires a text value.";
            }
            return null;
        }
        boolean ordering = op.equals("gt") || op.equals("gte") || op.equals("lt") || op.equals("lte");
        switch (type) {
            case "number" -> {
                if (!value.isNumber()) {
                    return "Value must be a number for numeric column '" + col.name() + "'.";
                }
                return null;
            }
            case "boolean" -> {
                if (ordering) {
                    return "operator:" + op + " is not supported for boolean column '" + col.name() + "'.";
                }
                if (!value.isBoolean()) {
                    return "Value must be true or false for boolean column '" + col.name() + "'.";
                }
                return null;
            }
            case "date" -> {
                if (!value.isTextual() || !isIsoDate(value.asText().trim())) {
                    return "Value must be an ISO date (yyyy-MM-dd) for date column '" + col.name() + "'.";
                }
                return null;
            }
            default -> {
                if (ordering) {
                    return "operator:" + op + " is not supported for string column '" + col.name() + "'.";
                }
                if (!value.isTextual()) {
                    return "Value must be text for column '" + col.name() + "'.";
                }
                return null;
            }
        }
    }

    private Object filterValue(ColumnDef col, String op, JsonNode value) {
        if ("number".equals(col.type()) && value.isNumber()) {
            if (value.isIntegralNumber() && value.canConvertToLong()) {
                return value.longValue();
            }
            return value.decimalValue();
        }
        if ("boolean".equals(col.type()) && value.isBoolean()) {
            return value.booleanValue();
        }
        return value.asText().trim();
    }

    private static boolean isIsoDate(String s) {
        if (s.length() != 10) {
            return false;
        }
        try {
            LocalDate.parse(s);
            return true;
        } catch (DateTimeParseException e) {
            return false;
        }
    }

    private static String text(JsonNode node) {
        if (node == null || !node.isTextual()) {
            return null;
        }
        String trimmed = node.asText().trim();
        return trimmed.isEmpty() ? null : trimmed;
    }
}
