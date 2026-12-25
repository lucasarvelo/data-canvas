package com.lucasarvelo.datacanvas.dataset;

import com.lucasarvelo.datacanvas.config.ApiException;
import com.lucasarvelo.datacanvas.config.AppProperties;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;

@Service
public class DatasetService {

    private static final int MAX_NAME = 120;
    private static final int MAX_DESCRIPTION = 500;
    private static final int MAX_SEARCH = 200;

    private final DatasetRepository repository;
    private final DatasetParser parser;
    private final JdbcClient jdbc;
    private final AppProperties properties;

    public DatasetService(DatasetRepository repository, DatasetParser parser, JdbcClient jdbc, AppProperties properties) {
        this.repository = repository;
        this.parser = parser;
        this.jdbc = jdbc;
        this.properties = properties;
    }

    public List<DatasetSummary> list() {
        return repository.findAll();
    }

    public DatasetDetail get(UUID id) {
        DatasetSummary summary = repository.findById(id)
                .orElseThrow(() -> ApiException.notFound("dataset_not_found", "Dataset not found."));
        List<Map<String, Object>> preview = repository.fetchPreview(id, 25, 0);
        return toDetail(summary, preview);
    }

    public RowsPage rows(UUID id, int page, int size, String search) {
        if (page < 0) {
            throw ApiException.badRequest("invalid_page", "Page must be zero or greater.");
        }
        if (size < 1 || size > 100) {
            throw ApiException.badRequest("invalid_page_size", "Page size must be between 1 and 100.");
        }
        DatasetSummary dataset = repository.findById(id)
                .orElseThrow(() -> ApiException.notFound("dataset_not_found", "Dataset not found."));

        String term = search == null ? "" : search.trim();
        if (term.length() > MAX_SEARCH) {
            throw ApiException.badRequest("invalid_search", "Search term must be 200 characters or fewer.");
        }
        String likePattern = term.isEmpty() ? null : "%" + escapeLike(term) + "%";

        String where = "FROM dataset_rows dr WHERE dr.dataset_id = :datasetId";
        String searchSql = " AND EXISTS (SELECT 1 FROM jsonb_each_text(dr.data) AS kv WHERE kv.value ILIKE :pattern ESCAPE '\\')";
        String order = " ORDER BY dr.row_index ASC LIMIT :size OFFSET :offset";

        long total;
        {
            JdbcClient.StatementSpec countSpec = jdbc.sql("SELECT count(*) " + where + (likePattern == null ? "" : searchSql))
                    .param("datasetId", id);
            if (likePattern != null) {
                countSpec = countSpec.param("pattern", likePattern);
            }
            total = countSpec.query(Long.class).single();
        }

        JdbcClient.StatementSpec rowsSpec = jdbc.sql("SELECT dr.data::text AS data " + where + (likePattern == null ? "" : searchSql) + order)
                .param("datasetId", id)
                .param("size", size)
                .param("offset", page * size);
        if (likePattern != null) {
            rowsSpec = rowsSpec.param("pattern", likePattern);
        }
        List<Map<String, Object>> rows = rowsSpec.query(String.class).list().stream()
                .map(repository::parseRow)
                .toList();

        List<String> columns = dataset.columns().stream().map(ColumnDef::name).toList();
        return new RowsPage(id, columns, rows, total, page, size, term);
    }

    @Transactional
    public DatasetSummary upload(MultipartFile file, String name, String description) {
        if (file == null) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "missing_file", "A file is required.", Map.of("file", "Choose a CSV or JSON file to upload."));
        }
        if (file.isEmpty()) {
            throw ApiException.badRequest("empty_file", "The uploaded file is empty.");
        }
        String originalFilename = sanitizeFilename(file.getOriginalFilename());
        DatasetParser.Format format = DatasetParser.formatFor(originalFilename);
        if (format == null) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "unsupported_file_type",
                    "Only .csv and .json files are supported.",
                    Map.of("file", "Only .csv and .json files are supported."));
        }
        if (file.getSize() > properties.maxBytes()) {
            throw new ApiException(HttpStatus.PAYLOAD_TOO_LARGE, "file_too_large",
                    "The uploaded file exceeds the " + properties.maxMegabytesLabel() + " MB limit.");
        }

        Map<String, String> errors = new LinkedHashMap<>();
        String resolvedName;
        if (name != null) {
            resolvedName = name.trim();
            if (resolvedName.isEmpty()) {
                errors.put("name", "Name must not be blank when provided.");
            } else if (resolvedName.length() > MAX_NAME) {
                errors.put("name", "Name must be " + MAX_NAME + " characters or fewer.");
            }
        } else {
            resolvedName = deriveName(originalFilename);
        }
        String resolvedDescription = description == null ? null : description.trim();
        if (resolvedDescription != null && resolvedDescription.isEmpty()) {
            resolvedDescription = null;
        }
        if (resolvedDescription != null && resolvedDescription.length() > MAX_DESCRIPTION) {
            errors.put("description", "Description must be " + MAX_DESCRIPTION + " characters or fewer.");
        }
        if (!errors.isEmpty()) {
            throw ApiException.validation(errors);
        }

        byte[] content;
        try {
            content = file.getBytes();
        } catch (IOException e) {
            throw ApiException.badRequest("invalid_file", "The uploaded file could not be read.");
        }
        if (content.length > properties.maxBytes()) {
            throw new ApiException(HttpStatus.PAYLOAD_TOO_LARGE, "file_too_large",
                    "The uploaded file exceeds the " + properties.maxMegabytesLabel() + " MB limit.");
        }

        ParsedDataset parsed = parser.parse(format, content, properties.maxRows(), properties.maxColumns());

        UUID id = UUID.randomUUID();
        String sourceType = format == DatasetParser.Format.CSV ? "UPLOAD_CSV" : "UPLOAD_JSON";
        repository.insertDataset(id, resolvedName, resolvedDescription, sourceType, originalFilename,
                parsed.rows().size(), parsed.columns());
        repository.insertRows(id, parsed.rows());

        return repository.findById(id).orElseThrow();
    }

    @Transactional
    public void delete(UUID id) {
        if (!repository.exists(id)) {
            throw ApiException.notFound("dataset_not_found", "Dataset not found.");
        }
        long widgetCount = repository.countWidgetsUsing(id);
        if (widgetCount > 0) {
            throw new ApiException(HttpStatus.CONFLICT, "dataset_in_use",
                    "This dataset is used by " + widgetCount + " widget" + (widgetCount == 1 ? "" : "s")
                            + ". Remove those widgets before deleting the dataset.",
                    Map.of(), Map.of("widgetCount", widgetCount));
        }
        repository.deleteDataset(id);
    }

    public static DatasetDetail toDetail(DatasetSummary s, List<Map<String, Object>> preview) {
        return new DatasetDetail(s.id(), s.name(), s.description(), s.sourceType(), s.originalFilename(),
                s.rowCount(), s.columnCount(), s.columns(), preview, s.usedByWidgetCount(), s.createdAt(), s.updatedAt());
    }

    private static String sanitizeFilename(String filename) {
        if (filename == null) {
            return "";
        }
        String normalized = filename.replace('\\', '/');
        int idx = normalized.lastIndexOf('/');
        String base = idx >= 0 ? normalized.substring(idx + 1) : normalized;
        base = base.trim();
        if (base.length() > 255) {
            base = base.substring(base.length() - 255);
        }
        return base;
    }

    private static String deriveName(String filename) {
        String base = filename;
        int dot = base.lastIndexOf('.');
        if (dot > 0) {
            base = base.substring(0, dot);
        }
        base = base.replace('_', ' ').trim();
        if (base.isEmpty()) {
            base = "Uploaded dataset";
        }
        if (base.length() > MAX_NAME) {
            base = base.substring(0, MAX_NAME).trim();
        }
        return base;
    }

    private static String escapeLike(String value) {
        String s = value.toLowerCase(Locale.ROOT);
        return s.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_");
    }
}
