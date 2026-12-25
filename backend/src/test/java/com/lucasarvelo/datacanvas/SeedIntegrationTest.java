package com.lucasarvelo.datacanvas;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.lucasarvelo.datacanvas.seed.SampleDataSeeder;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.testcontainers.containers.PostgreSQLContainer;

import java.util.HashMap;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Uses its own fresh database so seed counts are deterministic regardless of test order.
 */
@SpringBootTest
@AutoConfigureMockMvc
class SeedIntegrationTest {

    static final PostgreSQLContainer<?> POSTGRES = new PostgreSQLContainer<>("postgres:16-alpine")
            .withDatabaseName("data_canvas_seed_test")
            .withUsername("data_canvas")
            .withPassword("data_canvas");

    static {
        POSTGRES.start();
    }

    @DynamicPropertySource
    static void registerDatasource(DynamicPropertyRegistry registry) {
        registry.add("spring.datasource.url", POSTGRES::getJdbcUrl);
        registry.add("spring.datasource.username", POSTGRES::getUsername);
        registry.add("spring.datasource.password", POSTGRES::getPassword);
    }

    @Autowired
    MockMvc mockMvc;

    @Autowired
    ObjectMapper objectMapper;

    @Autowired
    SampleDataSeeder seeder;

    private JsonNode getJson(String url) throws Exception {
        String body = mockMvc.perform(get(url))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        return objectMapper.readTree(body);
    }

    @Test
    void seedsSyntheticSamplesDashboardsAndWidgetDataIdempotently() throws Exception {
        JsonNode datasets = getJson("/api/datasets");
        assertThat(datasets.isArray()).isTrue();
        assertThat(datasets).hasSize(3);

        Map<String, Integer> expectedRows = Map.of(
                "territory-sample.csv", 63,
                "regional-sales-2025.csv", 60,
                "support-operations.csv", 96);
        Map<String, String> datasetIdByFile = new HashMap<>();
        for (JsonNode dataset : datasets) {
            assertThat(dataset.get("sourceType").asText()).isEqualTo("SAMPLE");
            assertThat(dataset.get("description").asText()).containsIgnoringCase("synthetic");
            assertThat(dataset.get("rowCount").asInt()).isEqualTo(expectedRows.get(dataset.get("originalFilename").asText()));
            assertThat(dataset.get("columns").size()).isGreaterThan(2);
            assertThat(dataset.get("usedByWidgetCount").asInt()).isGreaterThan(0);
            datasetIdByFile.put(dataset.get("originalFilename").asText(), dataset.get("id").asText());
        }
        assertThat(datasetIdByFile.keySet()).containsExactlyInAnyOrderElementsOf(expectedRows.keySet());

        // Schema inference spot-checks on the seeded data.
        for (JsonNode dataset : datasets) {
            Map<String, String> types = new HashMap<>();
            dataset.get("columns").forEach(c -> types.put(c.get("name").asText(), c.get("type").asText()));
            if ("regional-sales-2025.csv".equals(dataset.get("originalFilename").asText())) {
                assertThat(types).containsEntry("quarter", "string").containsEntry("revenue", "number")
                        .containsEntry("deals", "number").containsEntry("rep", "string");
            }
            if ("territory-sample.csv".equals(dataset.get("originalFilename").asText())) {
                assertThat(types).containsEntry("population", "number").containsEntry("avg_diesel", "number")
                        .containsEntry("opportunity_score", "number").containsEntry("province", "string");
            }
            if ("support-operations.csv".equals(dataset.get("originalFilename").asText())) {
                assertThat(types).containsEntry("week", "string").containsEntry("tickets", "number")
                        .containsEntry("csat", "number");
            }
        }

        JsonNode dashboards = getJson("/api/dashboards");
        assertThat(dashboards).hasSize(3);
        Map<String, Integer> expectedWidgets = Map.of(
                "Sales Performance", 5,
                "Support Operations", 5,
                "Territory Opportunities", 4);
        Map<String, String> dashboardIdByName = new HashMap<>();
        for (JsonNode dashboard : dashboards) {
            String name = dashboard.get("name").asText();
            assertThat(expectedWidgets).containsKey(name);
            assertThat(dashboard.get("widgetCount").asInt()).isEqualTo(expectedWidgets.get(name));
            dashboardIdByName.put(name, dashboard.get("id").asText());
        }
        assertThat(new HashSet<>(dashboardIdByName.keySet())).isEqualTo(expectedWidgets.keySet());

        int totalWidgetsBefore = 0;
        for (Map.Entry<String, String> entry : dashboardIdByName.entrySet()) {
            JsonNode dashboard = getJson("/api/dashboards/" + entry.getValue());
            JsonNode widgets = dashboard.get("widgets");
            assertThat(widgets.size()).isEqualTo(expectedWidgets.get(entry.getKey()));
            assertThat(dashboard.get("datasets").size()).isEqualTo(3);

            JsonNode data = getJson("/api/dashboards/" + entry.getValue() + "/data");
            Map<String, JsonNode> dataById = new HashMap<>();
            data.get("widgets").forEach(w -> dataById.put(w.get("widgetId").asText(), w));
            assertThat(data.get("widgets").size()).isEqualTo(widgets.size());

            Set<String> chartTypes = new HashSet<>();
            for (JsonNode widget : widgets) {
                String widgetId = widget.get("id").asText();
                JsonNode widgetData = dataById.get(widgetId);
                assertThat(widgetData).as("data for widget %s", widget.get("title").asText()).isNotNull();
                assertThat(widgetData.hasNonNull("error")).as("error for widget %s: %s", widget.get("title").asText(), widgetData.get("error")).isFalse();
                String type = widget.get("chartType").asText();
                chartTypes.add(type);
                switch (type) {
                    case "KPI" -> assertThat(widgetData.get("kpi").get("value").isNumber()).isTrue();
                    case "TABLE" -> {
                        assertThat(widgetData.get("columns").size()).isGreaterThan(0);
                        assertThat(widgetData.get("rows").size()).isGreaterThan(0);
                        assertThat(widgetData.get("totalRows").asLong()).isGreaterThan(0);
                    }
                    default -> {
                        assertThat(widgetData.get("labels").size()).isGreaterThan(0);
                        assertThat(widgetData.get("series").size()).isGreaterThan(0);
                        assertThat(widgetData.get("series").get(0).get("values").size())
                                .isEqualTo(widgetData.get("labels").size());
                    }
                }
            }
            if ("Sales Performance".equals(entry.getKey())) {
                assertThat(chartTypes).containsExactlyInAnyOrder("KPI", "BAR", "LINE", "PIE", "TABLE");
                assertThat(dataById.values().stream().filter(w -> w.get("chartType").asText().equals("KPI")).findFirst().orElseThrow()
                        .get("kpi").get("value").asDouble()).isGreaterThan(0);
            }
            if ("Support Operations".equals(entry.getKey())) {
                assertThat(chartTypes).containsExactlyInAnyOrder("KPI", "LINE", "BAR", "TABLE");
            }
            totalWidgetsBefore += widgets.size();
        }

        // Idempotence: re-running the seeder must not add datasets, dashboards or widgets.
        seeder.seedIfEmpty();
        assertThat(getJson("/api/datasets")).hasSize(3);
        JsonNode dashboardsAfter = getJson("/api/dashboards");
        assertThat(dashboardsAfter).hasSize(3);
        int totalWidgetsAfter = 0;
        for (JsonNode dashboard : dashboardsAfter) {
            totalWidgetsAfter += dashboard.get("widgetCount").asInt();
        }
        assertThat(totalWidgetsAfter).isEqualTo(totalWidgetsBefore);
    }
}
