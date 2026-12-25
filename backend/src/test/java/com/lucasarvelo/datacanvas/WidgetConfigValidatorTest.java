package com.lucasarvelo.datacanvas;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.lucasarvelo.datacanvas.dashboard.WidgetConfig;
import com.lucasarvelo.datacanvas.dashboard.WidgetConfigValidator;
import com.lucasarvelo.datacanvas.dataset.ColumnDef;
import org.junit.jupiter.api.Test;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

class WidgetConfigValidatorTest {

    private final ObjectMapper mapper = new ObjectMapper();
    private final WidgetConfigValidator validator = new WidgetConfigValidator();

    private final List<ColumnDef> columns = List.of(
            new ColumnDef("region", "string", false),
            new ColumnDef("revenue", "number", true),
            new ColumnDef("deals", "number", false),
            new ColumnDef("active", "boolean", false),
            new ColumnDef("joined", "date", false)
    );

    private Map<String, String> errors() {
        return new LinkedHashMap<>();
    }

    private JsonNode json(String content) {
        try {
            return mapper.readTree(content);
        } catch (Exception e) {
            throw new RuntimeException(e);
        }
    }

    private WidgetConfig validate(String chartType, String configJson, Map<String, String> errors) {
        return validator.validate(json(configJson), chartType, columns, errors);
    }

    @Test
    void acceptsValidBarConfig() {
        Map<String, String> errors = errors();
        WidgetConfig config = validate("BAR", """
                {"dimension":"region","metrics":[{"key":"rev","label":"Revenue","column":"revenue","aggregation":"SUM"}],
                 "filters":[{"column":"revenue","operator":"gt","value":100},{"column":"region","operator":"contains","value":"nor"}],
                 "sort":{"by":"rev","direction":"desc"},"limit":10}
                """, errors);
        assertThat(errors).isEmpty();
        assertThat(config.dimension()).isEqualTo("region");
        assertThat(config.metrics()).hasSize(1);
        assertThat(config.metrics().get(0).aggregation()).isEqualTo("sum");
        assertThat(config.filters()).hasSize(2);
        assertThat(config.sort()).isEqualTo(new WidgetConfig.Sort("rev", "desc"));
        assertThat(config.limit()).isEqualTo(10);
    }

    @Test
    void acceptsValidKpiTableAndPieConfigs() {
        Map<String, String> kpiErrors = errors();
        WidgetConfig kpi = validate("KPI", """
                {"metrics":[{"key":"c","label":"Count","aggregation":"count"}]}
                """, kpiErrors);
        assertThat(kpiErrors).isEmpty();
        assertThat(kpi.metrics().get(0).column()).isNull();

        Map<String, String> tableErrors = errors();
        WidgetConfig table = validate("TABLE", """
                {"tableColumns":["region","revenue"],"sort":{"by":"revenue","direction":"desc"},"limit":25}
                """, tableErrors);
        assertThat(tableErrors).isEmpty();
        assertThat(table.tableColumns()).containsExactly("region", "revenue");

        Map<String, String> pieErrors = errors();
        WidgetConfig pie = validate("PIE", """
                {"dimension":"region","metrics":[{"key":"deals","label":"Deals","column":"deals","aggregation":"sum"}]}
                """, pieErrors);
        assertThat(pieErrors).isEmpty();
        assertThat(pie.dimension()).isEqualTo("region");
    }

    @Test
    void rejectsUnknownTopLevelAndNestedFields() {
        Map<String, String> errors = errors();
        validate("BAR", """
                {"dimension":"region","metrics":[{"key":"c","label":"Count","aggregation":"count","extra":1}],
                 "bogus":true}
                """, errors);
        assertThat(errors).containsKeys("config.bogus", "config.metrics[0].extra");
    }

    @Test
    void requiresDimensionForChartsButNotKpi() {
        Map<String, String> barErrors = errors();
        validate("BAR", """
                {"metrics":[{"key":"c","label":"Count","aggregation":"count"}]}
                """, barErrors);
        assertThat(barErrors).containsKey("config.dimension");

        Map<String, String> kpiErrors = errors();
        validate("KPI", """
                {"dimension":"region","metrics":[{"key":"c","label":"Count","aggregation":"count"}]}
                """, kpiErrors);
        assertThat(kpiErrors).containsKey("config.dimension");

        Map<String, String> unknownDim = errors();
        validate("LINE", """
                {"dimension":"nope","metrics":[{"key":"c","label":"Count","aggregation":"count"}]}
                """, unknownDim);
        assertThat(unknownDim).containsKey("config.dimension");
    }

    @Test
    void rejectsMetricsOnTableAndMissingMetricsOnCharts() {
        Map<String, String> tableErrors = errors();
        validate("TABLE", """
                {"metrics":[{"key":"c","label":"Count","aggregation":"count"}]}
                """, tableErrors);
        assertThat(tableErrors).containsKey("config.metrics");

        Map<String, String> chartErrors = errors();
        validate("LINE", """
                {"dimension":"joined","metrics":[]}
                """, chartErrors);
        assertThat(chartErrors).containsKey("config.metrics");
    }

    @Test
    void validatesAggregationColumnTypes() {
        Map<String, String> errors = errors();
        validate("BAR", """
                {"dimension":"region","metrics":[
                  {"key":"a","label":"Bad sum","column":"region","aggregation":"sum"},
                  {"key":"b","label":"Missing col","aggregation":"avg"},
                  {"key":"c","label":"Missing name","column":"ghost","aggregation":"max"},
                  {"key":"d","label":"Bad agg","column":"revenue","aggregation":"median"}
                ]}
                """, errors);
        assertThat(errors).containsKeys(
                "config.metrics[0].column",
                "config.metrics[1].column",
                "config.metrics[2].column",
                "config.metrics[3].aggregation");
    }

    @Test
    void rejectsInvalidMetricKeysLabelsAndDuplicates() {
        Map<String, String> errors = errors();
        validate("BAR", """
                {"dimension":"region","metrics":[
                  {"key":"1bad","label":"X","aggregation":"count"},
                  {"key":"dup","label":"","aggregation":"count"},
                  {"key":"dup","label":"Fine","aggregation":"count"}
                ]}
                """, errors);
        assertThat(errors).containsKeys("config.metrics[0].key", "config.metrics[1].label", "config.metrics[2].key");
    }

    @Test
    void validatesFiltersByOperatorAndColumnType() {
        Map<String, String> errors = errors();
        validate("BAR", """
                {"dimension":"region","metrics":[{"key":"c","label":"Count","aggregation":"count"}],
                 "filters":[
                   {"column":"region","operator":"contains","value":"a"},
                   {"column":"revenue","operator":"contains","value":"5"},
                   {"column":"revenue","operator":"gt","value":"not-a-number"},
                   {"column":"active","operator":"gt","value":true},
                   {"column":"active","operator":"eq","value":"true"},
                   {"column":"joined","operator":"gte","value":"2025-13-01"},
                   {"column":"region","operator":"like","value":"x"},
                   {"column":"ghost","operator":"eq","value":"x"},
                   {"column":"region","operator":"eq"}
                 ]}
                """, errors);
        assertThat(errors).containsKeys(
                "config.filters[1].operator",
                "config.filters[2].value",
                "config.filters[3].operator",
                "config.filters[4].value",
                "config.filters[5].value",
                "config.filters[6].operator",
                "config.filters[7].column",
                "config.filters[8].value");
        assertThat(errors).doesNotContainKey("config.filters[0].value");
    }

    @Test
    void acceptsValidFiltersForAllTypes() {
        Map<String, String> errors = errors();
        WidgetConfig config = validate("BAR", """
                {"dimension":"region","metrics":[{"key":"c","label":"Count","aggregation":"count"}],
                 "filters":[
                   {"column":"revenue","operator":"gte","value":10.5},
                   {"column":"active","operator":"eq","value":true},
                   {"column":"joined","operator":"lt","value":"2025-06-01"},
                   {"column":"region","operator":"neq","value":"Sur"}
                 ]}
                """, errors);
        assertThat(errors).isEmpty();
        assertThat(config.filters()).hasSize(4);
    }

    @Test
    void validatesSortTargets() {
        Map<String, String> chartErrors = errors();
        validate("BAR", """
                {"dimension":"region","metrics":[{"key":"c","label":"Count","aggregation":"count"}],
                 "sort":{"by":"nope","direction":"desc"}}
                """, chartErrors);
        assertThat(chartErrors).containsKey("config.sort.by");

        Map<String, String> directionErrors = errors();
        validate("BAR", """
                {"dimension":"region","metrics":[{"key":"c","label":"Count","aggregation":"count"}],
                 "sort":{"by":"dimension","direction":"sideways"}}
                """, directionErrors);
        assertThat(directionErrors).containsKey("config.sort.direction");

        Map<String, String> tableErrors = errors();
        validate("TABLE", """
                {"tableColumns":["region"],"sort":{"by":"revenue","direction":"desc"}}
                """, tableErrors);
        assertThat(tableErrors).containsKey("config.sort.by");

        Map<String, String> kpiSortErrors = errors();
        validate("KPI", """
                {"metrics":[{"key":"c","label":"Count","aggregation":"count"}],
                 "sort":{"by":"dimension","direction":"asc"}}
                """, kpiSortErrors);
        assertThat(kpiSortErrors).containsKey("config.sort");
    }

    @Test
    void validatesLimitBoundsByChartType() {
        Map<String, String> tooBigChart = errors();
        validate("BAR", """
                {"dimension":"region","metrics":[{"key":"c","label":"Count","aggregation":"count"}],"limit":51}
                """, tooBigChart);
        assertThat(tooBigChart).containsKey("config.limit");

        Map<String, String> tooBigTable = errors();
        validate("TABLE", """
                {"tableColumns":["region"],"limit":101}
                """, tooBigTable);
        assertThat(tooBigTable).containsKey("config.limit");

        Map<String, String> kpiLimit = errors();
        validate("KPI", """
                {"metrics":[{"key":"c","label":"Count","aggregation":"count"}],"limit":5}
                """, kpiLimit);
        assertThat(kpiLimit).containsKey("config.limit");

        Map<String, String> zero = errors();
        validate("BAR", """
                {"dimension":"region","metrics":[{"key":"c","label":"Count","aggregation":"count"}],"limit":0}
                """, zero);
        assertThat(zero).containsKey("config.limit");
    }

    @Test
    void validatesTableColumns() {
        Map<String, String> onChart = errors();
        validate("BAR", """
                {"dimension":"region","metrics":[{"key":"c","label":"Count","aggregation":"count"}],"tableColumns":["region"]}
                """, onChart);
        assertThat(onChart).containsKey("config.tableColumns");

        Map<String, String> badColumns = errors();
        validate("TABLE", """
                {"tableColumns":["region","ghost","region"]}
                """, badColumns);
        assertThat(badColumns).containsKeys("config.tableColumns[1]", "config.tableColumns[2]");

        Map<String, String> nonObject = errors();
        validate("BAR", "[]", nonObject);
        assertThat(nonObject).containsKey("config");
    }
}
