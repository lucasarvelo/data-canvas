package com.lucasarvelo.datacanvas.dataset;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

@Repository
public class DatasetRepository {

    private static final String SUMMARY_SELECT = """
            SELECT d.id, d.name, d.description, d.source_type, d.original_filename, d.row_count,
                   d.columns_json::text AS columns_text,
                   (SELECT count(*) FROM widgets w WHERE w.dataset_id = d.id) AS used_by_widget_count,
                   d.created_at, d.updated_at
            FROM datasets d
            """;

    private final JdbcClient jdbc;
    private final JdbcTemplate template;
    private final ObjectMapper objectMapper;

    public DatasetRepository(JdbcClient jdbc, JdbcTemplate template, ObjectMapper objectMapper) {
        this.jdbc = jdbc;
        this.template = template;
        this.objectMapper = objectMapper;
    }

    public List<DatasetSummary> findAll() {
        return jdbc.sql(SUMMARY_SELECT + " ORDER BY d.updated_at DESC, d.name ASC")
                .query((rs, n) -> mapSummary(rs))
                .list();
    }

    public Optional<DatasetSummary> findById(UUID id) {
        return jdbc.sql(SUMMARY_SELECT + " WHERE d.id = :id")
                .param("id", id)
                .query((rs, n) -> mapSummary(rs))
                .optional();
    }

    public boolean exists(UUID id) {
        return jdbc.sql("SELECT exists(SELECT 1 FROM datasets WHERE id = :id)")
                .param("id", id)
                .query(Boolean.class)
                .single();
    }

    public long count() {
        return jdbc.sql("SELECT count(*) FROM datasets").query(Long.class).single();
    }

    public long countWidgetsUsing(UUID datasetId) {
        return jdbc.sql("SELECT count(*) FROM widgets WHERE dataset_id = :id")
                .param("id", datasetId)
                .query(Long.class)
                .single();
    }

    public void insertDataset(UUID id, String name, String description, String sourceType,
                              String originalFilename, int rowCount, List<ColumnDef> columns) {
        OffsetDateTime now = OffsetDateTime.now(ZoneOffset.UTC);
        jdbc.sql("""
                        INSERT INTO datasets (id, name, description, source_type, original_filename, row_count, columns_json, created_at, updated_at)
                        VALUES (:id, :name, :description, :sourceType, :originalFilename, :rowCount, CAST(:columns AS jsonb), :now, :now)
                        """)
                .param("id", id)
                .param("name", name)
                .param("description", description)
                .param("sourceType", sourceType)
                .param("originalFilename", originalFilename)
                .param("rowCount", rowCount)
                .param("columns", writeJson(columns))
                .param("now", now)
                .update();
    }

    private record RowEntry(int index, Map<String, Object> data) {
    }

    public void insertRows(UUID datasetId, List<Map<String, Object>> rows) {
        if (rows.isEmpty()) {
            return;
        }
        List<RowEntry> entries = new java.util.ArrayList<>(rows.size());
        for (int i = 0; i < rows.size(); i++) {
            entries.add(new RowEntry(i, rows.get(i)));
        }
        template.batchUpdate(
                "INSERT INTO dataset_rows (dataset_id, row_index, data) VALUES (?, ?, CAST(? AS jsonb))",
                entries,
                500,
                (ps, entry) -> {
                    ps.setObject(1, datasetId);
                    ps.setInt(2, entry.index());
                    ps.setString(3, writeJson(entry.data()));
                });
    }

    public void deleteDataset(UUID id) {
        jdbc.sql("DELETE FROM datasets WHERE id = :id").param("id", id).update();
    }

    public List<Map<String, Object>> fetchPreview(UUID datasetId, int limit, int offset) {
        List<String> jsonRows = jdbc.sql("""
                        SELECT data::text AS data FROM dataset_rows
                        WHERE dataset_id = :datasetId
                        ORDER BY row_index ASC
                        LIMIT :limit OFFSET :offset
                        """)
                .param("datasetId", datasetId)
                .param("limit", limit)
                .param("offset", offset)
                .query(String.class)
                .list();
        return jsonRows.stream().map(this::parseRow).toList();
    }

    public Map<String, Object> parseRow(String json) {
        try {
            return objectMapper.readValue(json, new TypeReference<java.util.LinkedHashMap<String, Object>>() {
            });
        } catch (Exception e) {
            throw new IllegalStateException("Stored row is not valid JSON", e);
        }
    }

    private DatasetSummary mapSummary(java.sql.ResultSet rs) throws java.sql.SQLException {
        List<ColumnDef> columns = parseColumns(rs.getString("columns_text"));
        return new DatasetSummary(
                rs.getObject("id", UUID.class),
                rs.getString("name"),
                rs.getString("description"),
                rs.getString("source_type"),
                rs.getString("original_filename"),
                rs.getInt("row_count"),
                columns.size(),
                columns,
                rs.getInt("used_by_widget_count"),
                rs.getObject("created_at", OffsetDateTime.class).toInstant(),
                rs.getObject("updated_at", OffsetDateTime.class).toInstant()
        );
    }

    public List<ColumnDef> parseColumns(String json) {
        try {
            return objectMapper.readValue(json, new TypeReference<List<ColumnDef>>() {
            });
        } catch (Exception e) {
            throw new IllegalStateException("Stored columns_json is invalid", e);
        }
    }

    private String writeJson(Object value) {
        try {
            return objectMapper.writeValueAsString(value);
        } catch (Exception e) {
            throw new IllegalStateException("Could not serialize JSON", e);
        }
    }
}
