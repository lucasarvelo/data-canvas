package com.lucasarvelo.datacanvas;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.lucasarvelo.datacanvas.dataset.DatasetService;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.TestInstance;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.within;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@TestInstance(TestInstance.Lifecycle.PER_CLASS)
class DashboardApiIntegrationTest extends AbstractIntegrationTest {

    private static final String FIXTURE = """
            region,segment,revenue,units,active,joined
            Norte,Enterprise,100,2,true,2025-01-10
            Norte,SMB,50,5,true,2025-01-11
            Sur,Enterprise,200,4,false,2025-02-01
            Sur,SMB,25,1,true,2025-02-02
            Este,Enterprise,300,6,true,2025-03-01
            """;

    @Autowired
    MockMvc mockMvc;

    @Autowired
    ObjectMapper objectMapper;

    @Autowired
    DatasetService datasetService;

    @Autowired
    JdbcClient jdbc;

    String datasetId;

    @BeforeAll
    void uploadFixture() {
        MockMultipartFile file = new MockMultipartFile("file", "widget-fixture.csv", "text/csv", FIXTURE.getBytes(StandardCharsets.UTF_8));
        datasetId = datasetService.upload(file, "Widget Fixture", "Controlled dataset for widget tests").id().toString();
    }

    private JsonNode body(MvcResult result) throws Exception {
        String content = result.getResponse().getContentAsString();
        return content.isEmpty() ? null : objectMapper.readTree(content);
    }

    private MvcResult postJson(String url, Object payload) throws Exception {
        return mockMvc.perform(post(url).contentType(MediaType.APPLICATION_JSON)
                .content(objectMapper.writeValueAsString(payload))).andReturn();
    }

    private MvcResult putJson(String url, Object payload) throws Exception {
        return mockMvc.perform(put(url).contentType(MediaType.APPLICATION_JSON)
                .content(objectMapper.writeValueAsString(payload))).andReturn();
    }

    private JsonNode createDashboard(String name) throws Exception {
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("name", name);
        payload.put("description", "Integration test dashboard");
        MvcResult result = postJson("/api/dashboards", payload);
        assertThat(result.getResponse().getStatus()).isEqualTo(201);
        return body(result);
    }

    private Map<String, Object> widgetPayload(String title, String chartType, String configJson, String layoutJson) throws Exception {
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("title", title);
        payload.put("datasetId", datasetId);
        payload.put("chartType", chartType);
        payload.put("config", objectMapper.readTree(configJson));
        if (layoutJson != null) {
            payload.put("layout", objectMapper.readTree(layoutJson));
        }
        return payload;
    }

    private MvcResult postWidgetRaw(String dashboardId, Map<String, Object> payload) throws Exception {
        return postJson("/api/dashboards/" + dashboardId + "/widgets", payload);
    }

    private JsonNode createWidget(String dashboardId, String title, String chartType, String configJson, String layoutJson) throws Exception {
        MvcResult result = postWidgetRaw(dashboardId, widgetPayload(title, chartType, configJson, layoutJson));
        assertThat(result.getResponse().getStatus()).as(result.getResponse().getContentAsString()).isEqualTo(201);
        return body(result);
    }

    private JsonNode expectValidationError(MvcResult result, String field) throws Exception {
        assertThat(result.getResponse().getStatus()).as(result.getResponse().getContentAsString()).isEqualTo(400);
        JsonNode error = body(result);
        assertThat(error.get("error").asText()).isEqualTo("validation_error");
        assertThat(error.get("fieldErrors").has(field))
                .as("expected fieldErrors.%s in %s", field, error)
                .isTrue();
        return error;
    }

    private JsonNode getData(String dashboardId) throws Exception {
        MvcResult result = mockMvc.perform(get("/api/dashboards/" + dashboardId + "/data"))
                .andExpect(status().isOk())
                .andReturn();
        return body(result);
    }

    private JsonNode widgetData(JsonNode data, String widgetId) {
        for (JsonNode widget : data.get("widgets")) {
            if (widget.get("widgetId").asText().equals(widgetId)) {
                return widget;
            }
        }
        throw new AssertionError("No computed data for widget " + widgetId);
    }

    private void assertNumber(JsonNode node, double expected) {
        assertThat(node).isNotNull();
        assertThat(node.isNumber()).as("expected number but got %s", node).isTrue();
        assertThat(node.asDouble()).isCloseTo(expected, within(0.0001));
    }

    // ------------------------------------------------------------ dashboard CRUD

    @Test
    void dashboardCrudAndValidation() throws Exception {
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("name", "  My Board  ");
        payload.put("description", " hello ");
        MvcResult created = postJson("/api/dashboards", payload);
        assertThat(created.getResponse().getStatus()).isEqualTo(201);
        JsonNode dashboard = body(created);
        String id = dashboard.get("id").asText();
        assertThat(dashboard.get("name").asText()).isEqualTo("My Board");
        assertThat(dashboard.get("description").asText()).isEqualTo("hello");
        assertThat(dashboard.get("widgets").size()).isZero();
        assertThat(dashboard.get("datasets").size()).isGreaterThan(0);

        MvcResult listResult = mockMvc.perform(get("/api/dashboards"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[?(@.id == '" + id + "')].widgetCount",
                        org.hamcrest.Matchers.contains(0)))
                .andReturn();
        assertThat(listResult.getResponse().getContentAsString()).contains(id);

        MvcResult blank = postJson("/api/dashboards", Map.of("name", "   "));
        expectValidationError(blank, "name");
        MvcResult tooLong = postJson("/api/dashboards", Map.of("name", "x".repeat(81)));
        expectValidationError(tooLong, "name");
        MvcResult longDescription = postJson("/api/dashboards", Map.of("name", "ok", "description", "d".repeat(401)));
        expectValidationError(longDescription, "description");

        MvcResult renamed = putJson("/api/dashboards/" + id, Map.of("name", "Renamed Board", "description", "updated"));
        assertThat(renamed.getResponse().getStatus()).isEqualTo(200);
        assertThat(body(renamed).get("name").asText()).isEqualTo("Renamed Board");

        mockMvc.perform(get("/api/dashboards/" + id))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.name").value("Renamed Board"));

        mockMvc.perform(delete("/api/dashboards/" + id)).andExpect(status().isNoContent());
        mockMvc.perform(get("/api/dashboards/" + id))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.error").value("dashboard_not_found"));
        mockMvc.perform(delete("/api/dashboards/" + id)).andExpect(status().isNotFound());
        mockMvc.perform(get("/api/dashboards/00000000-0000-0000-0000-000000000000"))
                .andExpect(status().isNotFound());
    }

    // ------------------------------------------------------------ widget CRUD + validation

    @Test
    void widgetCrudDefaultsAndValidation() throws Exception {
        String dashboardId = createDashboard("Widget CRUD Board").get("id").asText();

        JsonNode kpi = createWidget(dashboardId, "Total revenue", "KPI",
                """
                {"metrics":[{"key":"total_revenue","label":"Total revenue","column":"revenue","aggregation":"sum"}]}
                """, null);
        assertThat(kpi.get("chartType").asText()).isEqualTo("KPI");
        assertThat(kpi.get("layout").get("x").asInt()).isZero();
        assertThat(kpi.get("layout").get("y").asInt()).isZero();
        assertThat(kpi.get("layout").get("w").asInt()).isEqualTo(3);
        assertThat(kpi.get("layout").get("h").asInt()).isEqualTo(2);
        assertThat(kpi.get("config").get("metrics").get(0).get("aggregation").asText()).isEqualTo("sum");
        String kpiId = kpi.get("id").asText();

        JsonNode bar = createWidget(dashboardId, "Revenue by region", "BAR",
                """
                {"dimension":"region","metrics":[{"key":"rev","label":"Revenue","column":"revenue","aggregation":"sum"}]}
                """, null);
        JsonNode barLayout = bar.get("layout");
        assertThat(barLayout.get("w").asInt()).isEqualTo(6);
        assertThat(barLayout.get("h").asInt()).isEqualTo(4);
        assertThat(barLayout.get("y").asInt()).isZero();
        assertNoOverlap(kpi.get("layout"), barLayout);

        JsonNode table = createWidget(dashboardId, "Raw table", "TABLE", "{}", null);
        JsonNode tableLayout = table.get("layout");
        assertThat(tableLayout.get("w").asInt()).isEqualTo(12);
        assertThat(tableLayout.get("h").asInt()).isEqualTo(5);
        assertThat(tableLayout.get("y").asInt()).isGreaterThanOrEqualTo(2);
        assertNoOverlap(kpi.get("layout"), tableLayout);
        assertNoOverlap(barLayout, tableLayout);

        // ---- invalid widgets return clear field errors and nothing is created
        expectValidationError(postWidgetRaw(dashboardId, widgetPayload(" ", "KPI",
                "{\"metrics\":[{\"key\":\"c\",\"label\":\"Count\",\"aggregation\":\"count\"}]}", null)), "title");
        expectValidationError(postWidgetRaw(dashboardId, widgetPayload("x".repeat(81), "KPI",
                "{\"metrics\":[{\"key\":\"c\",\"label\":\"Count\",\"aggregation\":\"count\"}]}", null)), "title");
        expectValidationError(postWidgetRaw(dashboardId, widgetPayload("Bad type", "DONUT",
                "{\"dimension\":\"region\",\"metrics\":[{\"key\":\"c\",\"label\":\"Count\",\"aggregation\":\"count\"}]}", null)), "chartType");

        Map<String, Object> unknownDataset = widgetPayload("Unknown ds", "KPI",
                "{\"metrics\":[{\"key\":\"c\",\"label\":\"Count\",\"aggregation\":\"count\"}]}", null);
        unknownDataset.put("datasetId", UUID.randomUUID().toString());
        expectValidationError(postWidgetRaw(dashboardId, unknownDataset), "datasetId");

        expectValidationError(postWidgetRaw(dashboardId, widgetPayload("No dim", "PIE",
                "{\"metrics\":[{\"key\":\"c\",\"label\":\"Count\",\"aggregation\":\"count\"}]}", null)), "config.dimension");
        expectValidationError(postWidgetRaw(dashboardId, widgetPayload("Bad sum", "BAR",
                "{\"dimension\":\"region\",\"metrics\":[{\"key\":\"rev\",\"label\":\"Rev\",\"column\":\"region\",\"aggregation\":\"sum\"}]}", null)),
                "config.metrics[0].column");
        expectValidationError(postWidgetRaw(dashboardId, widgetPayload("Unknown field", "BAR",
                "{\"dimension\":\"region\",\"metrics\":[{\"key\":\"c\",\"label\":\"Count\",\"aggregation\":\"count\"}],\"surprise\":true}", null)),
                "config.surprise");
        expectValidationError(postWidgetRaw(dashboardId, widgetPayload("Bad layout", "KPI",
                "{\"metrics\":[{\"key\":\"c\",\"label\":\"Count\",\"aggregation\":\"count\"}]}", "{\"x\":10,\"y\":0,\"w\":6,\"h\":2}")),
                "layout.w");

        mockMvc.perform(get("/api/dashboards/" + dashboardId))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.widgets.length()").value(3))
                .andExpect(jsonPath("$.datasets[?(@.id == '" + datasetId + "')].columns").isNotEmpty());

        // ---- update keeps layout when omitted and applies new config
        Map<String, Object> update = widgetPayload("Revenue total", "KPI",
                """
                {"metrics":[{"key":"total_revenue","label":"Total revenue","column":"revenue","aggregation":"avg"}]}
                """, null);
        MvcResult updated = putJson("/api/widgets/" + kpiId, update);
        assertThat(updated.getResponse().getStatus()).isEqualTo(200);
        JsonNode updatedWidget = body(updated);
        assertThat(updatedWidget.get("title").asText()).isEqualTo("Revenue total");
        assertThat(updatedWidget.get("config").get("metrics").get(0).get("aggregation").asText()).isEqualTo("avg");
        assertThat(updatedWidget.get("layout")).isEqualTo(kpi.get("layout"));

        // update with an invalid config leaves the widget untouched
        expectValidationError(putJson("/api/widgets/" + kpiId, widgetPayload("Revenue total", "BAR",
                "{\"metrics\":[{\"key\":\"c\",\"label\":\"Count\",\"aggregation\":\"count\"}]}", null)), "config.dimension");
        mockMvc.perform(get("/api/dashboards/" + dashboardId))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.widgets[?(@.id == '" + kpiId + "')].config.metrics[0].aggregation").value("avg"));

        mockMvc.perform(delete("/api/widgets/" + kpiId)).andExpect(status().isNoContent());
        mockMvc.perform(delete("/api/widgets/" + kpiId)).andExpect(status().isNotFound());
        mockMvc.perform(get("/api/dashboards/" + dashboardId))
                .andExpect(jsonPath("$.widgets.length()").value(2));
    }

    private void assertNoOverlap(JsonNode a, JsonNode b) {
        int ax = a.get("x").asInt(), ay = a.get("y").asInt(), aw = a.get("w").asInt(), ah = a.get("h").asInt();
        int bx = b.get("x").asInt(), by = b.get("y").asInt(), bw = b.get("w").asInt(), bh = b.get("h").asInt();
        boolean separate = ax + aw <= bx || bx + bw <= ax || ay + ah <= by || by + bh <= ay;
        assertThat(separate).as("widgets overlap: %s and %s", a, b).isTrue();
    }

    // ------------------------------------------------------------ aggregation engine

    @Test
    void computesAggregationsFiltersSortsTablesAndKpis() throws Exception {
        String dashboardId = createDashboard("Analytics Board").get("id").asText();
        Map<String, String> ids = new LinkedHashMap<>();

        ids.put("kpiSum", createWidget(dashboardId, "Sum revenue", "KPI",
                "{\"metrics\":[{\"key\":\"total\",\"label\":\"Revenue\",\"column\":\"revenue\",\"aggregation\":\"sum\"}]}", null).get("id").asText());
        ids.put("kpiCount", createWidget(dashboardId, "Row count", "KPI",
                "{\"metrics\":[{\"key\":\"rows\",\"label\":\"Rows\",\"aggregation\":\"count\"}]}", null).get("id").asText());
        ids.put("kpiCountColumn", createWidget(dashboardId, "Count column", "KPI",
                "{\"metrics\":[{\"key\":\"rows\",\"label\":\"Rows\",\"column\":\"region\",\"aggregation\":\"count\"}]}", null).get("id").asText());
        ids.put("kpiFilteredEq", createWidget(dashboardId, "Norte count", "KPI",
                "{\"metrics\":[{\"key\":\"rows\",\"label\":\"Rows\",\"aggregation\":\"count\"}],\"filters\":[{\"column\":\"region\",\"operator\":\"eq\",\"value\":\"Norte\"}]}", null).get("id").asText());
        ids.put("kpiFilteredNeq", createWidget(dashboardId, "Not Norte count", "KPI",
                "{\"metrics\":[{\"key\":\"rows\",\"label\":\"Rows\",\"aggregation\":\"count\"}],\"filters\":[{\"column\":\"region\",\"operator\":\"neq\",\"value\":\"Norte\"}]}", null).get("id").asText());
        ids.put("kpiNumGt", createWidget(dashboardId, "Revenue > 100", "KPI",
                "{\"metrics\":[{\"key\":\"total\",\"label\":\"Revenue\",\"column\":\"revenue\",\"aggregation\":\"sum\"}],\"filters\":[{\"column\":\"revenue\",\"operator\":\"gt\",\"value\":100}]}", null).get("id").asText());
        ids.put("kpiContains", createWidget(dashboardId, "Enterprise revenue", "KPI",
                "{\"metrics\":[{\"key\":\"total\",\"label\":\"Revenue\",\"column\":\"revenue\",\"aggregation\":\"sum\"}],\"filters\":[{\"column\":\"segment\",\"operator\":\"contains\",\"value\":\"enter\"}]}", null).get("id").asText());
        ids.put("kpiBool", createWidget(dashboardId, "Active count", "KPI",
                "{\"metrics\":[{\"key\":\"rows\",\"label\":\"Rows\",\"aggregation\":\"count\"}],\"filters\":[{\"column\":\"active\",\"operator\":\"eq\",\"value\":true}]}", null).get("id").asText());
        ids.put("kpiDate", createWidget(dashboardId, "Since Feb", "KPI",
                "{\"metrics\":[{\"key\":\"rows\",\"label\":\"Rows\",\"aggregation\":\"count\"}],\"filters\":[{\"column\":\"joined\",\"operator\":\"gte\",\"value\":\"2025-02-01\"}]}", null).get("id").asText());
        ids.put("kpiAvg", createWidget(dashboardId, "Avg units", "KPI",
                "{\"metrics\":[{\"key\":\"avg_units\",\"label\":\"Avg units\",\"column\":\"units\",\"aggregation\":\"avg\"}]}", null).get("id").asText());
        ids.put("kpiMin", createWidget(dashboardId, "Min revenue", "KPI",
                "{\"metrics\":[{\"key\":\"min_rev\",\"label\":\"Min revenue\",\"column\":\"revenue\",\"aggregation\":\"min\"}]}", null).get("id").asText());
        ids.put("kpiMax", createWidget(dashboardId, "Max revenue", "KPI",
                "{\"metrics\":[{\"key\":\"max_rev\",\"label\":\"Max revenue\",\"column\":\"revenue\",\"aggregation\":\"max\"}]}", null).get("id").asText());
        ids.put("kpiCombo", createWidget(dashboardId, "Combo filter", "KPI",
                "{\"metrics\":[{\"key\":\"total\",\"label\":\"Revenue\",\"column\":\"revenue\",\"aggregation\":\"sum\"}],\"filters\":[{\"column\":\"region\",\"operator\":\"eq\",\"value\":\"Norte\"},{\"column\":\"revenue\",\"operator\":\"gt\",\"value\":60}]}", null).get("id").asText());

        ids.put("barRegionSum", createWidget(dashboardId, "Revenue by region", "BAR",
                "{\"dimension\":\"region\",\"metrics\":[{\"key\":\"revenue\",\"label\":\"Revenue\",\"column\":\"revenue\",\"aggregation\":\"sum\"}],\"sort\":{\"by\":\"revenue\",\"direction\":\"desc\"},\"limit\":5}", null).get("id").asText());
        ids.put("barSegmentAvg", createWidget(dashboardId, "Avg units by segment", "BAR",
                "{\"dimension\":\"segment\",\"metrics\":[{\"key\":\"avg_units\",\"label\":\"Avg units\",\"column\":\"units\",\"aggregation\":\"avg\"}],\"sort\":{\"by\":\"dimension\",\"direction\":\"asc\"}}", null).get("id").asText());
        ids.put("lineJoinedCount", createWidget(dashboardId, "Rows by date", "LINE",
                "{\"dimension\":\"joined\",\"metrics\":[{\"key\":\"rows\",\"label\":\"Rows\",\"aggregation\":\"count\"}],\"sort\":{\"by\":\"dimension\",\"direction\":\"asc\"},\"limit\":10}", null).get("id").asText());
        ids.put("pieSegmentCount", createWidget(dashboardId, "Share by segment", "PIE",
                "{\"dimension\":\"segment\",\"metrics\":[{\"key\":\"rows\",\"label\":\"Rows\",\"aggregation\":\"count\"}]}", null).get("id").asText());
        ids.put("barFilteredTop", createWidget(dashboardId, "Active revenue by region", "BAR",
                "{\"dimension\":\"region\",\"metrics\":[{\"key\":\"revenue\",\"label\":\"Revenue\",\"column\":\"revenue\",\"aggregation\":\"sum\"}],\"filters\":[{\"column\":\"active\",\"operator\":\"eq\",\"value\":true}],\"sort\":{\"by\":\"revenue\",\"direction\":\"desc\"},\"limit\":2}", null).get("id").asText());

        ids.put("tableTop", createWidget(dashboardId, "Top rows", "TABLE",
                "{\"tableColumns\":[\"region\",\"revenue\",\"active\"],\"sort\":{\"by\":\"revenue\",\"direction\":\"desc\"},\"limit\":3}", null).get("id").asText());
        ids.put("tableFilter", createWidget(dashboardId, "Norte rows", "TABLE",
                "{\"dimension\":\"segment\",\"tableColumns\":[\"region\",\"segment\"],\"filters\":[{\"column\":\"region\",\"operator\":\"eq\",\"value\":\"Norte\"}],\"sort\":{\"by\":\"dimension\",\"direction\":\"asc\"}}", null).get("id").asText());
        ids.put("tableAll", createWidget(dashboardId, "All columns", "TABLE", "{}", null).get("id").asText());
        ids.put("tableLimit", createWidget(dashboardId, "Limited rows", "TABLE",
                "{\"tableColumns\":[\"region\"],\"limit\":2}", null).get("id").asText());

        JsonNode data = getData(dashboardId);
        assertThat(data.get("dashboardId").asText()).isEqualTo(dashboardId);
        assertThat(data.get("widgets").size()).isEqualTo(ids.size());

        // KPI aggregations
        JsonNode sum = widgetData(data, ids.get("kpiSum"));
        assertThat(sum.hasNonNull("error")).isFalse();
        assertNumber(sum.get("kpi").get("value"), 675);
        assertThat(sum.get("kpi").get("label").asText()).isEqualTo("Revenue");
        assertNumber(widgetData(data, ids.get("kpiCount")).get("kpi").get("value"), 5);
        assertNumber(widgetData(data, ids.get("kpiCountColumn")).get("kpi").get("value"), 5);
        assertNumber(widgetData(data, ids.get("kpiFilteredEq")).get("kpi").get("value"), 2);
        assertNumber(widgetData(data, ids.get("kpiFilteredNeq")).get("kpi").get("value"), 3);
        assertNumber(widgetData(data, ids.get("kpiNumGt")).get("kpi").get("value"), 500);
        assertNumber(widgetData(data, ids.get("kpiContains")).get("kpi").get("value"), 600);
        assertNumber(widgetData(data, ids.get("kpiBool")).get("kpi").get("value"), 4);
        assertNumber(widgetData(data, ids.get("kpiDate")).get("kpi").get("value"), 3);
        assertNumber(widgetData(data, ids.get("kpiAvg")).get("kpi").get("value"), 3.6);
        assertNumber(widgetData(data, ids.get("kpiMin")).get("kpi").get("value"), 25);
        assertNumber(widgetData(data, ids.get("kpiMax")).get("kpi").get("value"), 300);
        assertNumber(widgetData(data, ids.get("kpiCombo")).get("kpi").get("value"), 100);

        // BAR sorted by metric desc, grouped by dimension
        JsonNode bar = widgetData(data, ids.get("barRegionSum"));
        assertThat(bar.get("chartType").asText()).isEqualTo("BAR");
        assertThat(bar.get("labels")).extracting(JsonNode::asText).containsExactly("Este", "Sur", "Norte");
        assertThat(bar.get("series")).hasSize(1);
        assertThat(bar.get("series").get(0).get("key").asText()).isEqualTo("revenue");
        assertThat(bar.get("series").get(0).get("name").asText()).isEqualTo("Revenue");
        assertThat(bar.get("series").get(0).get("values")).extracting(JsonNode::asDouble)
                .containsExactly(300.0, 225.0, 150.0);

        // AVG aggregation with dimension sort asc
        JsonNode avgBar = widgetData(data, ids.get("barSegmentAvg"));
        assertThat(avgBar.get("labels")).extracting(JsonNode::asText).containsExactly("Enterprise", "SMB");
        assertThat(avgBar.get("series").get(0).get("values")).extracting(JsonNode::asDouble)
                .containsExactly(4.0, 3.0);

        // LINE sorted by dimension asc
        JsonNode line = widgetData(data, ids.get("lineJoinedCount"));
        assertThat(line.get("labels")).extracting(JsonNode::asText)
                .containsExactly("2025-01-10", "2025-01-11", "2025-02-01", "2025-02-02", "2025-03-01");
        assertThat(line.get("series").get(0).get("values")).extracting(JsonNode::asLong)
                .containsExactly(1L, 1L, 1L, 1L, 1L);

        // PIE default sort: first metric desc
        JsonNode pie = widgetData(data, ids.get("pieSegmentCount"));
        assertThat(pie.get("labels")).extracting(JsonNode::asText).containsExactly("Enterprise", "SMB");
        assertThat(pie.get("series").get(0).get("values")).extracting(JsonNode::asLong).containsExactly(3L, 2L);

        // BAR with boolean filter and limit
        JsonNode filteredBar = widgetData(data, ids.get("barFilteredTop"));
        assertThat(filteredBar.get("labels")).extracting(JsonNode::asText).containsExactly("Este", "Norte");
        assertThat(filteredBar.get("series").get(0).get("values")).extracting(JsonNode::asDouble)
                .containsExactly(300.0, 150.0);

        // TABLE projections, sort, limit, total rows
        JsonNode tableTop = widgetData(data, ids.get("tableTop"));
        assertThat(tableTop.get("chartType").asText()).isEqualTo("TABLE");
        assertThat(tableTop.get("columns")).extracting(JsonNode::asText).containsExactly("region", "revenue", "active");
        assertThat(tableTop.get("totalRows").asLong()).isEqualTo(5);
        assertThat(tableTop.get("rows")).hasSize(3);
        assertThat(tableTop.get("rows").get(0).get("region").asText()).isEqualTo("Este");
        assertNumber(tableTop.get("rows").get(0).get("revenue"), 300);
        assertThat(tableTop.get("rows").get(0).get("active").asBoolean()).isTrue();
        assertThat(tableTop.get("rows").get(1).get("region").asText()).isEqualTo("Sur");
        assertNumber(tableTop.get("rows").get(1).get("revenue"), 200);
        assertThat(tableTop.get("rows").get(1).get("active").asBoolean()).isFalse();

        JsonNode tableFilter = widgetData(data, ids.get("tableFilter"));
        assertThat(tableFilter.get("totalRows").asLong()).isEqualTo(2);
        assertThat(tableFilter.get("rows")).hasSize(2);
        assertThat(tableFilter.get("rows").get(0).get("segment").asText()).isEqualTo("Enterprise");
        assertThat(tableFilter.get("rows").get(1).get("segment").asText()).isEqualTo("SMB");
        assertThat(tableFilter.get("rows").get(0).get("region").asText()).isEqualTo("Norte");

        JsonNode tableAll = widgetData(data, ids.get("tableAll"));
        assertThat(tableAll.get("columns")).extracting(JsonNode::asText)
                .containsExactly("region", "segment", "revenue", "units", "active", "joined");
        assertThat(tableAll.get("rows")).hasSize(5);
        assertThat(tableAll.get("totalRows").asLong()).isEqualTo(5);

        JsonNode tableLimit = widgetData(data, ids.get("tableLimit"));
        assertThat(tableLimit.get("rows")).hasSize(2);
        assertThat(tableLimit.get("totalRows").asLong()).isEqualTo(5);

        // ---- a stored widget config corrupted outside the API must not fail the dashboard
        jdbc.sql("UPDATE widgets SET config = CAST('{\"metrics\":[]}' AS jsonb) WHERE id = :id")
                .param("id", UUID.fromString(ids.get("kpiSum")))
                .update();
        JsonNode afterCorruption = getData(dashboardId);
        assertThat(afterCorruption.get("widgets").size()).isEqualTo(ids.size());
        JsonNode broken = widgetData(afterCorruption, ids.get("kpiSum"));
        assertThat(broken.hasNonNull("error")).isTrue();
        assertNumber(widgetData(afterCorruption, ids.get("kpiCount")).get("kpi").get("value"), 5);
    }

    // ------------------------------------------------------------ layout

    @Test
    void layoutUpdateValidationAndPersistence() throws Exception {
        String dashboardId = createDashboard("Layout Board").get("id").asText();
        JsonNode kpi = createWidget(dashboardId, "KPI", "KPI",
                "{\"metrics\":[{\"key\":\"c\",\"label\":\"Count\",\"aggregation\":\"count\"}]}", "{\"x\":0,\"y\":0,\"w\":3,\"h\":2}");
        JsonNode bar = createWidget(dashboardId, "Bar", "BAR",
                "{\"dimension\":\"region\",\"metrics\":[{\"key\":\"c\",\"label\":\"Count\",\"aggregation\":\"count\"}]}", "{\"x\":0,\"y\":2,\"w\":6,\"h\":4}");
        String kpiId = kpi.get("id").asText();
        String barId = bar.get("id").asText();

        List<Map<String, Object>> newLayout = List.of(
                Map.of("id", kpiId, "x", 6, "y", 0, "w", 6, "h", 3),
                Map.of("id", barId, "x", 0, "y", 0, "w", 3, "h", 2));
        MvcResult updated = putJson("/api/dashboards/" + dashboardId + "/layout", newLayout);
        assertThat(updated.getResponse().getStatus()).isEqualTo(200);
        JsonNode detail = body(updated);
        Map<String, JsonNode> layouts = new LinkedHashMap<>();
        detail.get("widgets").forEach(w -> layouts.put(w.get("id").asText(), w.get("layout")));
        assertThat(layouts.get(kpiId).get("x").asInt()).isEqualTo(6);
        assertThat(layouts.get(barId).get("w").asInt()).isEqualTo(3);

        // persisted
        MvcResult fetched = mockMvc.perform(get("/api/dashboards/" + dashboardId)).andExpect(status().isOk()).andReturn();
        Map<String, JsonNode> fetchedLayouts = new LinkedHashMap<>();
        body(fetched).get("widgets").forEach(w -> fetchedLayouts.put(w.get("id").asText(), w.get("layout")));
        assertThat(fetchedLayouts.get(kpiId).get("w").asInt()).isEqualTo(6);

        // invalid payloads
        expectValidationError(putJson("/api/dashboards/" + dashboardId + "/layout", List.of()), "layout");

        expectValidationError(putJson("/api/dashboards/" + dashboardId + "/layout", List.of(
                Map.of("id", kpiId, "x", 0, "y", 0, "w", 3, "h", 2),
                Map.of("id", kpiId, "x", 3, "y", 0, "w", 3, "h", 2))), "layout[1].id");

        expectValidationError(putJson("/api/dashboards/" + dashboardId + "/layout", List.of(
                Map.of("id", kpiId, "x", 0, "y", 0, "w", 3, "h", 2),
                Map.of("id", UUID.randomUUID().toString(), "x", 3, "y", 0, "w", 3, "h", 2))), "layout[1].id");

        expectValidationError(putJson("/api/dashboards/" + dashboardId + "/layout", List.of(
                Map.of("id", kpiId, "x", 10, "y", 0, "w", 6, "h", 2))), "layout[0].w");

        expectValidationError(putJson("/api/dashboards/" + dashboardId + "/layout", List.of(
                Map.of("id", kpiId, "x", 0, "y", 0, "w", 2, "h", 2))), "layout[0].w");

        expectValidationError(putJson("/api/dashboards/" + dashboardId + "/layout", List.of(
                Map.of("id", kpiId, "x", 0, "y", 0, "w", 3, "h", 0))), "layout[0].h");

        expectValidationError(putJson("/api/dashboards/" + dashboardId + "/layout", List.of(
                Map.of("id", kpiId, "x", -1, "y", 0, "w", 3, "h", 2))), "layout[0].x");

        Map<String, Object> missingY = new LinkedHashMap<>();
        missingY.put("id", kpiId);
        missingY.put("x", 0);
        missingY.put("w", 3);
        missingY.put("h", 2);
        expectValidationError(putJson("/api/dashboards/" + dashboardId + "/layout", List.of(missingY)), "layout[0].y");

        mockMvc.perform(put("/api/dashboards/00000000-0000-0000-0000-000000000000/layout")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(newLayout)))
                .andExpect(status().isNotFound());

        // failed validations did not change stored layout
        MvcResult afterInvalid = mockMvc.perform(get("/api/dashboards/" + dashboardId)).andReturn();
        Map<String, JsonNode> unchanged = new LinkedHashMap<>();
        body(afterInvalid).get("widgets").forEach(w -> unchanged.put(w.get("id").asText(), w.get("layout")));
        assertThat(unchanged.get(kpiId).get("x").asInt()).isEqualTo(6);
    }

    // ------------------------------------------------------------ integrity

    @Test
    void preventsDeletingDatasetInUseAndCascadesDashboardWidgets() throws Exception {
        MockMultipartFile file = new MockMultipartFile("file", "in-use.csv", "text/csv", "a,b\n1,2\n".getBytes(StandardCharsets.UTF_8));
        String localDatasetId = datasetService.upload(file, "In Use Dataset", null).id().toString();
        String dashboardId = createDashboard("Usage Board").get("id").asText();
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("title", "Count rows");
        payload.put("datasetId", localDatasetId);
        payload.put("chartType", "KPI");
        payload.put("config", objectMapper.readTree("{\"metrics\":[{\"key\":\"c\",\"label\":\"Count\",\"aggregation\":\"count\"}]}"));
        MvcResult created = postWidgetRaw(dashboardId, payload);
        assertThat(created.getResponse().getStatus()).isEqualTo(201);
        String widgetId = body(created).get("id").asText();

        MvcResult conflict = mockMvc.perform(delete("/api/datasets/" + localDatasetId))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.error").value("dataset_in_use"))
                .andExpect(jsonPath("$.widgetCount").value(1))
                .andReturn();
        assertThat(body(conflict).get("message").asText()).contains("1 widget");

        mockMvc.perform(get("/api/datasets/" + localDatasetId))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.usedByWidgetCount").value(1));

        mockMvc.perform(delete("/api/widgets/" + widgetId)).andExpect(status().isNoContent());
        mockMvc.perform(delete("/api/datasets/" + localDatasetId)).andExpect(status().isNoContent());
        mockMvc.perform(get("/api/datasets/" + localDatasetId)).andExpect(status().isNotFound());

        // Deleting a dashboard cascades its widgets, releasing datasets for deletion.
        MockMultipartFile second = new MockMultipartFile("file", "cascade.csv", "text/csv", "a,b\n1,2\n".getBytes(StandardCharsets.UTF_8));
        String cascadeDatasetId = datasetService.upload(second, "Cascade Dataset", null).id().toString();
        String cascadeDashboardId = createDashboard("Cascade Board").get("id").asText();
        payload.put("datasetId", cascadeDatasetId);
        MvcResult cascadeWidget = postWidgetRaw(cascadeDashboardId, payload);
        assertThat(cascadeWidget.getResponse().getStatus()).isEqualTo(201);
        String cascadeWidgetId = body(cascadeWidget).get("id").asText();

        mockMvc.perform(delete("/api/dashboards/" + cascadeDashboardId)).andExpect(status().isNoContent());
        mockMvc.perform(put("/api/widgets/" + cascadeWidgetId).contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(payload)))
                .andExpect(status().isNotFound());
        mockMvc.perform(delete("/api/datasets/" + cascadeDatasetId)).andExpect(status().isNoContent());

        // Unknown widget update/delete -> 404
        mockMvc.perform(put("/api/widgets/00000000-0000-0000-0000-000000000000").contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(payload)))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.error").value("widget_not_found"));
        mockMvc.perform(delete("/api/widgets/00000000-0000-0000-0000-000000000000"))
                .andExpect(status().isNotFound());
    }

    @Test
    void unknownDashboardReturns404ForWidgetsAndData() throws Exception {
        String missing = UUID.randomUUID().toString();
        Map<String, Object> payload = widgetPayload("Orphan", "KPI",
                "{\"metrics\":[{\"key\":\"c\",\"label\":\"Count\",\"aggregation\":\"count\"}]}", null);
        mockMvc.perform(post("/api/dashboards/" + missing + "/widgets")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(payload)))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.error").value("dashboard_not_found"));
        mockMvc.perform(get("/api/dashboards/" + missing + "/data"))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.error").value("dashboard_not_found"));
    }
}
