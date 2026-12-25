package com.lucasarvelo.datacanvas.seed;

import com.lucasarvelo.datacanvas.config.AppProperties;
import com.lucasarvelo.datacanvas.dashboard.DashboardRepository;
import com.lucasarvelo.datacanvas.dashboard.WidgetConfig;
import com.lucasarvelo.datacanvas.dashboard.WidgetLayout;
import com.lucasarvelo.datacanvas.dataset.DatasetParser;
import com.lucasarvelo.datacanvas.dataset.DatasetRepository;
import com.lucasarvelo.datacanvas.dataset.DatasetSummary;
import com.lucasarvelo.datacanvas.dataset.ParsedDataset;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;

import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * Seeds three clearly-labeled synthetic sample datasets and three demo dashboards.
 * Seeding is idempotent: datasets are only inserted when the datasets table is empty and
 * dashboards are only inserted when the dashboards table is empty.
 */
@Component
public class SampleDataSeeder implements ApplicationRunner {

    private static final Logger log = LoggerFactory.getLogger(SampleDataSeeder.class);

    private final DatasetRepository datasetRepository;
    private final DatasetParser parser;
    private final DashboardRepository dashboardRepository;
    private final AppProperties properties;
    private final TransactionTemplate transactionTemplate;

    public SampleDataSeeder(DatasetRepository datasetRepository, DatasetParser parser,
                            DashboardRepository dashboardRepository, AppProperties properties,
                            TransactionTemplate transactionTemplate) {
        this.datasetRepository = datasetRepository;
        this.parser = parser;
        this.dashboardRepository = dashboardRepository;
        this.properties = properties;
        this.transactionTemplate = transactionTemplate;
    }

    @Override
    public void run(ApplicationArguments args) {
        if (!properties.seedEnabled()) {
            return;
        }
        seedIfEmpty();
    }

    public void seedIfEmpty() {
        transactionTemplate.executeWithoutResult(status -> {
            if (datasetRepository.count() == 0) {
                seedDatasets();
            }
            if (dashboardRepository.count() == 0) {
                seedDashboards();
            }
        });
    }

    private record SampleSpec(String filename, String name, String description) {
    }

    private static final List<SampleSpec> SAMPLES = List.of(
            new SampleSpec("territory-sample.csv", "Territory Sample (synthetic)",
                    "Synthetic town-level sample with population, business, fuel and opportunity indicators for demo widgets. Illustrative values only — not official statistics."),
            new SampleSpec("regional-sales-2025.csv", "Regional Sales 2025 (synthetic)",
                    "Synthetic 2025 regional sales sample across quarters, regions, reps and products for demo dashboards."),
            new SampleSpec("support-operations.csv", "Support Operations (synthetic)",
                    "Synthetic weekly support queue sample by channel and priority for demo dashboards.")
    );

    private void seedDatasets() {
        for (SampleSpec spec : SAMPLES) {
            byte[] content;
            try (InputStream in = new ClassPathResource("samples/" + spec.filename()).getInputStream()) {
                content = in.readAllBytes();
            } catch (IOException e) {
                throw new IllegalStateException("Missing bundled sample file: " + spec.filename(), e);
            }
            ParsedDataset parsed = parser.parse(DatasetParser.Format.CSV, content,
                    properties.maxRows(), properties.maxColumns());
            UUID id = UUID.randomUUID();
            datasetRepository.insertDataset(id, spec.name(), spec.description(), "SAMPLE",
                    spec.filename(), parsed.rows().size(), parsed.columns());
            datasetRepository.insertRows(id, parsed.rows());
            log.info("Seeded synthetic sample dataset '{}' ({} rows)", spec.name(), parsed.rows().size());
        }
    }

    private void seedDashboards() {
        Map<String, UUID> sampleIds = new LinkedHashMap<>();
        for (DatasetSummary dataset : datasetRepository.findAll()) {
            if ("SAMPLE".equals(dataset.sourceType()) && dataset.originalFilename() != null) {
                sampleIds.putIfAbsent(dataset.originalFilename(), dataset.id());
            }
        }
        if (sampleIds.isEmpty()) {
            log.info("No synthetic sample datasets found; skipping demo dashboard seed.");
            return;
        }
        seedSalesDashboard(sampleIds.get("regional-sales-2025.csv"));
        seedSupportDashboard(sampleIds.get("support-operations.csv"));
        seedTerritoryDashboard(sampleIds.get("territory-sample.csv"));
    }

    private void seedSalesDashboard(UUID datasetId) {
        if (datasetId == null) {
            return;
        }
        UUID dashboardId = createDashboard("Sales Performance",
                "Synthetic regional sales demo: total revenue, revenue by region and quarter, deals by product and top rows.");
        addWidget(dashboardId, datasetId, "Total revenue", "KPI",
                new WidgetConfig(null,
                        List.of(new WidgetConfig.Metric("total_revenue", "Total revenue", "revenue", "sum")),
                        null, null, null, null),
                new WidgetLayout(0, 0, 3, 2));
        addWidget(dashboardId, datasetId, "Revenue by region", "BAR",
                new WidgetConfig("region",
                        List.of(new WidgetConfig.Metric("revenue", "Revenue", "revenue", "sum")),
                        null, new WidgetConfig.Sort("revenue", "desc"), 10, null),
                new WidgetLayout(0, 2, 7, 4));
        addWidget(dashboardId, datasetId, "Revenue by quarter", "LINE",
                new WidgetConfig("quarter",
                        List.of(new WidgetConfig.Metric("revenue", "Revenue", "revenue", "sum")),
                        null, new WidgetConfig.Sort("dimension", "asc"), 10, null),
                new WidgetLayout(7, 2, 5, 4));
        addWidget(dashboardId, datasetId, "Deals by product", "PIE",
                new WidgetConfig("product",
                        List.of(new WidgetConfig.Metric("deals", "Deals", "deals", "sum")),
                        null, new WidgetConfig.Sort("deals", "desc"), 10, null),
                new WidgetLayout(0, 6, 4, 4));
        addWidget(dashboardId, datasetId, "Top sales rows", "TABLE",
                new WidgetConfig(null, null, null, new WidgetConfig.Sort("revenue", "desc"), 10,
                        List.of("rep", "region", "quarter", "product", "revenue", "deals", "target")),
                new WidgetLayout(4, 6, 8, 5));
    }

    private void seedSupportDashboard(UUID datasetId) {
        if (datasetId == null) {
            return;
        }
        UUID dashboardId = createDashboard("Support Operations",
                "Synthetic support queue demo: ticket volume, response time and CSAT by channel and week.");
        addWidget(dashboardId, datasetId, "Total tickets", "KPI",
                new WidgetConfig(null,
                        List.of(new WidgetConfig.Metric("total_tickets", "Total tickets", "tickets", "sum")),
                        null, null, null, null),
                new WidgetLayout(0, 0, 3, 2));
        addWidget(dashboardId, datasetId, "Avg CSAT", "KPI",
                new WidgetConfig(null,
                        List.of(new WidgetConfig.Metric("avg_csat", "Avg CSAT", "csat", "avg")),
                        null, null, null, null),
                new WidgetLayout(3, 0, 3, 2));
        addWidget(dashboardId, datasetId, "Tickets by week", "LINE",
                new WidgetConfig("week",
                        List.of(new WidgetConfig.Metric("tickets", "Tickets", "tickets", "sum")),
                        null, new WidgetConfig.Sort("dimension", "asc"), 12, null),
                new WidgetLayout(0, 2, 7, 4));
        addWidget(dashboardId, datasetId, "Avg response by channel", "BAR",
                new WidgetConfig("channel",
                        List.of(new WidgetConfig.Metric("avg_response", "Avg response (h)", "avg_response_hours", "avg")),
                        null, new WidgetConfig.Sort("avg_response", "desc"), 10, null),
                new WidgetLayout(7, 2, 5, 4));
        addWidget(dashboardId, datasetId, "Channel summary", "TABLE",
                new WidgetConfig(null, null, null, new WidgetConfig.Sort("tickets", "desc"), 10,
                        List.of("week", "channel", "priority", "tickets", "resolved", "avg_response_hours", "csat")),
                new WidgetLayout(0, 6, 12, 5));
    }

    private void seedTerritoryDashboard(UUID datasetId) {
        if (datasetId == null) {
            return;
        }
        UUID dashboardId = createDashboard("Territory Opportunities",
                "Synthetic territory sample demo: opportunity score by province, company density and town table.");
        addWidget(dashboardId, datasetId, "Total opportunity score", "KPI",
                new WidgetConfig(null,
                        List.of(new WidgetConfig.Metric("opportunity", "Total opportunity score", "opportunity_score", "sum")),
                        null, null, null, null),
                new WidgetLayout(0, 0, 3, 2));
        addWidget(dashboardId, datasetId, "Top provinces by opportunity", "BAR",
                new WidgetConfig("province",
                        List.of(new WidgetConfig.Metric("opportunity", "Opportunity score", "opportunity_score", "sum")),
                        null, new WidgetConfig.Sort("opportunity", "desc"), 10, null),
                new WidgetLayout(3, 0, 9, 4));
        addWidget(dashboardId, datasetId, "Companies by province", "PIE",
                new WidgetConfig("province",
                        List.of(new WidgetConfig.Metric("companies", "Companies", "companies", "sum")),
                        null, new WidgetConfig.Sort("companies", "desc"), 10, null),
                new WidgetLayout(0, 4, 6, 4));
        addWidget(dashboardId, datasetId, "Municipalities", "TABLE",
                new WidgetConfig(null, null, null, new WidgetConfig.Sort("opportunity_score", "desc"), 12,
                        List.of("province", "municipality", "population", "companies", "fuel_stations", "opportunity_score")),
                new WidgetLayout(6, 4, 6, 5));
    }

    private UUID createDashboard(String name, String description) {
        UUID id = UUID.randomUUID();
        dashboardRepository.insertDashboard(id, name, description);
        return id;
    }

    private void addWidget(UUID dashboardId, UUID datasetId, String title, String chartType,
                           WidgetConfig config, WidgetLayout layout) {
        dashboardRepository.insertWidget(UUID.randomUUID(), dashboardId, title, datasetId, chartType, config, layout);
    }

    @SuppressWarnings("unused")
    private static List<String> listOf(String... values) {
        return new ArrayList<>(List.of(values));
    }
}
