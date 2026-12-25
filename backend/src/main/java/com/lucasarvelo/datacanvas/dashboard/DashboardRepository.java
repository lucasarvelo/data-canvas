package com.lucasarvelo.datacanvas.dashboard;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Repository
public class DashboardRepository {

    private static final String DASHBOARD_SELECT = """
            SELECT d.id, d.name, d.description,
                   (SELECT count(*) FROM widgets w WHERE w.dashboard_id = d.id) AS widget_count,
                   d.created_at, d.updated_at
            FROM dashboards d
            """;

    private static final String WIDGET_SELECT = """
            SELECT w.id, w.dashboard_id, w.title, w.dataset_id, w.chart_type, w.config::text AS config_text,
                   w.layout::text AS layout_text, w.created_at, w.updated_at
            FROM widgets w
            """;

    private final JdbcClient jdbc;
    private final ObjectMapper objectMapper;

    public DashboardRepository(JdbcClient jdbc, ObjectMapper objectMapper) {
        this.jdbc = jdbc;
        this.objectMapper = objectMapper;
    }

    public List<DashboardSummary> findAll() {
        return jdbc.sql(DASHBOARD_SELECT + " ORDER BY d.updated_at DESC, d.name ASC")
                .query((rs, n) -> mapDashboard(rs))
                .list();
    }

    public Optional<DashboardSummary> findById(UUID id) {
        return jdbc.sql(DASHBOARD_SELECT + " WHERE d.id = :id")
                .param("id", id)
                .query((rs, n) -> mapDashboard(rs))
                .optional();
    }

    public boolean exists(UUID id) {
        return jdbc.sql("SELECT exists(SELECT 1 FROM dashboards WHERE id = :id)")
                .param("id", id)
                .query(Boolean.class)
                .single();
    }

    public long count() {
        return jdbc.sql("SELECT count(*) FROM dashboards").query(Long.class).single();
    }

    public void insertDashboard(UUID id, String name, String description) {
        OffsetDateTime now = OffsetDateTime.now(ZoneOffset.UTC);
        jdbc.sql("""
                        INSERT INTO dashboards (id, name, description, created_at, updated_at)
                        VALUES (:id, :name, :description, :now, :now)
                        """)
                .param("id", id)
                .param("name", name)
                .param("description", description)
                .param("now", now)
                .update();
    }

    public void updateDashboard(UUID id, String name, String description) {
        jdbc.sql("""
                        UPDATE dashboards SET name = :name, description = :description, updated_at = :now
                        WHERE id = :id
                        """)
                .param("id", id)
                .param("name", name)
                .param("description", description)
                .param("now", OffsetDateTime.now(ZoneOffset.UTC))
                .update();
    }

    public void deleteDashboard(UUID id) {
        jdbc.sql("DELETE FROM dashboards WHERE id = :id").param("id", id).update();
    }

    public void touchDashboard(UUID id) {
        jdbc.sql("UPDATE dashboards SET updated_at = :now WHERE id = :id")
                .param("id", id)
                .param("now", OffsetDateTime.now(ZoneOffset.UTC))
                .update();
    }

    public List<Widget> findWidgets(UUID dashboardId) {
        return jdbc.sql(WIDGET_SELECT + " WHERE w.dashboard_id = :dashboardId ORDER BY w.created_at ASC, w.id ASC")
                .param("dashboardId", dashboardId)
                .query((rs, n) -> mapWidget(rs))
                .list();
    }

    public Optional<Widget> findWidget(UUID widgetId) {
        return jdbc.sql(WIDGET_SELECT + " WHERE w.id = :id")
                .param("id", widgetId)
                .query((rs, n) -> mapWidget(rs))
                .optional();
    }

    public List<UUID> findWidgetIds(UUID dashboardId) {
        return jdbc.sql("SELECT id FROM widgets WHERE dashboard_id = :dashboardId")
                .param("dashboardId", dashboardId)
                .query(UUID.class)
                .list();
    }

    public void insertWidget(UUID id, UUID dashboardId, String title, UUID datasetId, String chartType,
                             WidgetConfig config, WidgetLayout layout) {
        OffsetDateTime now = OffsetDateTime.now(ZoneOffset.UTC);
        jdbc.sql("""
                        INSERT INTO widgets (id, dashboard_id, title, dataset_id, chart_type, config, layout, created_at, updated_at)
                        VALUES (:id, :dashboardId, :title, :datasetId, :chartType,
                                CAST(:config AS jsonb), CAST(:layout AS jsonb), :now, :now)
                        """)
                .param("id", id)
                .param("dashboardId", dashboardId)
                .param("title", title)
                .param("datasetId", datasetId)
                .param("chartType", chartType)
                .param("config", writeJson(config))
                .param("layout", writeJson(layout))
                .param("now", now)
                .update();
    }

    public void updateWidget(UUID id, String title, UUID datasetId, String chartType,
                             WidgetConfig config, WidgetLayout layout) {
        jdbc.sql("""
                        UPDATE widgets
                        SET title = :title, dataset_id = :datasetId, chart_type = :chartType,
                            config = CAST(:config AS jsonb), layout = CAST(:layout AS jsonb), updated_at = :now
                        WHERE id = :id
                        """)
                .param("id", id)
                .param("title", title)
                .param("datasetId", datasetId)
                .param("chartType", chartType)
                .param("config", writeJson(config))
                .param("layout", writeJson(layout))
                .param("now", OffsetDateTime.now(ZoneOffset.UTC))
                .update();
    }

    public int updateWidgetLayout(UUID widgetId, UUID dashboardId, WidgetLayout layout) {
        return jdbc.sql("""
                        UPDATE widgets SET layout = CAST(:layout AS jsonb), updated_at = :now
                        WHERE id = :id AND dashboard_id = :dashboardId
                        """)
                .param("id", widgetId)
                .param("dashboardId", dashboardId)
                .param("layout", writeJson(layout))
                .param("now", OffsetDateTime.now(ZoneOffset.UTC))
                .update();
    }

    public boolean deleteWidget(UUID widgetId) {
        return jdbc.sql("DELETE FROM widgets WHERE id = :id").param("id", widgetId).update() > 0;
    }

    private DashboardSummary mapDashboard(ResultSet rs) throws SQLException {
        return new DashboardSummary(
                rs.getObject("id", UUID.class),
                rs.getString("name"),
                rs.getString("description"),
                rs.getInt("widget_count"),
                rs.getObject("created_at", OffsetDateTime.class).toInstant(),
                rs.getObject("updated_at", OffsetDateTime.class).toInstant()
        );
    }

    private Widget mapWidget(ResultSet rs) throws SQLException {
        UUID id = rs.getObject("id", UUID.class);
        return new Widget(
                id,
                rs.getObject("dashboard_id", UUID.class),
                rs.getString("title"),
                rs.getObject("dataset_id", UUID.class),
                rs.getString("chart_type"),
                readConfig(rs.getString("config_text"), id),
                readLayout(rs.getString("layout_text"), id),
                rs.getObject("created_at", OffsetDateTime.class).toInstant(),
                rs.getObject("updated_at", OffsetDateTime.class).toInstant()
        );
    }

    private WidgetConfig readConfig(String json, UUID widgetId) {
        try {
            return objectMapper.readValue(json, WidgetConfig.class);
        } catch (Exception e) {
            throw new IllegalStateException("Stored config is invalid for widget " + widgetId, e);
        }
    }

    private WidgetLayout readLayout(String json, UUID widgetId) {
        try {
            return objectMapper.readValue(json, WidgetLayout.class);
        } catch (Exception e) {
            throw new IllegalStateException("Stored layout is invalid for widget " + widgetId, e);
        }
    }

    private String writeJson(Object value) {
        try {
            return objectMapper.writeValueAsString(value);
        } catch (Exception e) {
            throw new IllegalStateException("Could not serialize JSON", e);
        }
    }

    @SuppressWarnings("unused")
    private static Instant toInstant(OffsetDateTime odt) {
        return odt == null ? null : odt.toInstant();
    }
}
