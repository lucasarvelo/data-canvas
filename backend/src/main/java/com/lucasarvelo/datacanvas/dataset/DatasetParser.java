package com.lucasarvelo.datacanvas.dataset;

import com.fasterxml.jackson.core.JsonParser;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.lucasarvelo.datacanvas.config.ApiException;
import org.apache.commons.csv.CSVFormat;
import org.apache.commons.csv.CSVParser;
import org.apache.commons.csv.CSVRecord;
import org.apache.commons.csv.DuplicateHeaderMode;
import org.springframework.stereotype.Component;

import java.io.IOException;
import java.io.StringReader;
import java.io.UncheckedIOException;
import java.math.BigDecimal;
import java.nio.ByteBuffer;
import java.nio.charset.CharacterCodingException;
import java.nio.charset.CodingErrorAction;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/**
 * Parses uploaded CSV and JSON files into typed rows. Type inference is deterministic:
 * a column is "number" when every non-null value is numeric, "boolean" when every value
 * is true/false, "date" when every value is an ISO yyyy-MM-dd date, otherwise "string".
 */
@Component
public class DatasetParser {

    public enum Format { CSV, JSON }

    private static final int MAX_NUMBER_LENGTH = 40;

    private final ObjectMapper strictMapper;

    public DatasetParser(ObjectMapper objectMapper) {
        this.strictMapper = objectMapper.copy()
                .enable(JsonParser.Feature.STRICT_DUPLICATE_DETECTION);
    }

    public static Format formatFor(String filename) {
        if (filename == null) {
            return null;
        }
        String lower = filename.toLowerCase(Locale.ROOT);
        if (lower.endsWith(".csv")) {
            return Format.CSV;
        }
        if (lower.endsWith(".json")) {
            return Format.JSON;
        }
        return null;
    }

    public ParsedDataset parse(Format format, byte[] content, int maxRows, int maxColumns) {
        if (content == null || content.length == 0) {
            throw ApiException.badRequest("empty_file", "The uploaded file is empty.");
        }
        String text = decodeUtf8(content);
        if (text.startsWith("\uFEFF")) {
            text = text.substring(1);
        }
        if (text.isBlank()) {
            throw ApiException.badRequest("empty_file", "The uploaded file is empty.");
        }
        if (text.indexOf('\u0000') >= 0) {
            throw ApiException.badRequest("invalid_file", "The uploaded file does not look like UTF-8 CSV or JSON text.");
        }
        return switch (format) {
            case CSV -> parseCsv(text, maxRows, maxColumns);
            case JSON -> parseJson(text, maxRows, maxColumns);
        };
    }

    private String decodeUtf8(byte[] content) {
        try {
            return StandardCharsets.UTF_8.newDecoder()
                    .onMalformedInput(CodingErrorAction.REPORT)
                    .onUnmappableCharacter(CodingErrorAction.REPORT)
                    .decode(ByteBuffer.wrap(content))
                    .toString();
        } catch (CharacterCodingException e) {
            throw ApiException.badRequest("invalid_encoding", "The file must be UTF-8 encoded text.");
        }
    }

    // ---------------------------------------------------------------- CSV

    private ParsedDataset parseCsv(String text, int maxRows, int maxColumns) {
        CSVFormat format = CSVFormat.DEFAULT.builder()
                .setHeader()
                .setSkipHeaderRecord(true)
                .setIgnoreEmptyLines(true)
                .setTrim(true)
                .setAllowMissingColumnNames(false)
                .setDuplicateHeaderMode(DuplicateHeaderMode.DISALLOW)
                .build();

        List<String> headers = new ArrayList<>();
        Set<String> seenLower = new HashSet<>();
        List<Map<String, Object>> rawRows = new ArrayList<>();

        try (CSVParser parser = CSVParser.parse(new StringReader(text), format)) {
            List<String> rawHeaders = parser.getHeaderNames();
            if (rawHeaders.isEmpty()) {
                throw ApiException.badRequest("empty_dataset", "The CSV file is empty; a header row and at least one data row are required.");
            }
            for (String raw : rawHeaders) {
                String name = raw == null ? "" : raw.trim();
                if (name.isEmpty()) {
                    throw ApiException.badRequest("invalid_csv", "The CSV header contains an empty column name.");
                }
                if (!seenLower.add(name.toLowerCase(Locale.ROOT))) {
                    throw ApiException.badRequest("invalid_csv", "The CSV header contains a duplicate column name: '" + name + "'.");
                }
                headers.add(name);
            }
            if (headers.size() > maxColumns) {
                throw ApiException.badRequest("too_many_columns",
                        "The file has " + headers.size() + " columns; the limit is " + maxColumns + ".");
            }

            for (CSVRecord record : parser) {
                int rowNumber = rawRows.size() + 1;
                if (record.size() > headers.size()) {
                    throw ApiException.badRequest("invalid_csv",
                            "Row " + rowNumber + " has " + record.size() + " fields but the header has " + headers.size() + " columns.");
                }
                if (rawRows.size() >= maxRows) {
                    throw tooManyRows(maxRows);
                }
                Map<String, Object> row = new LinkedHashMap<>();
                for (int i = 0; i < headers.size(); i++) {
                    String value = i < record.size() ? record.get(i) : null;
                    if (value != null) {
                        value = value.trim();
                        if (value.isEmpty()) {
                            value = null;
                        }
                    }
                    row.put(headers.get(i), value);
                }
                rawRows.add(row);
            }
        } catch (ApiException e) {
            throw e;
        } catch (IllegalArgumentException e) {
            throw ApiException.badRequest("invalid_csv", summarizeCsvError(e));
        } catch (UncheckedIOException e) {
            throw ApiException.badRequest("invalid_csv", "Malformed CSV: " + e.getCause().getMessage());
        } catch (IOException e) {
            throw ApiException.badRequest("invalid_csv", summarizeCsvError(e));
        }

        if (rawRows.isEmpty()) {
            throw ApiException.badRequest("empty_dataset", "The CSV file contains a header but no data rows.");
        }
        return inferAndCoerce(headers, rawRows);
    }

    private String summarizeCsvError(Exception e) {
        String message = e.getMessage() == null ? "The file could not be parsed as CSV." : e.getMessage();
        if (message.contains("header contains a duplicate")) {
            return "The CSV header contains duplicate column names.";
        }
        if (message.contains("header name is missing")) {
            return "The CSV header contains an empty column name.";
        }
        return "Malformed CSV: " + message;
    }

    // ---------------------------------------------------------------- JSON

    private ParsedDataset parseJson(String text, int maxRows, int maxColumns) {
        JsonNode root;
        try {
            root = strictMapper.readTree(text);
        } catch (JsonProcessingException e) {
            String detail = e.getOriginalMessage() == null ? "invalid JSON" : e.getOriginalMessage();
            throw ApiException.badRequest("invalid_json", "Malformed JSON: " + detail);
        }
        if (root == null || !root.isArray()) {
            throw ApiException.badRequest("invalid_json", "The JSON root must be an array of objects.");
        }
        ArrayNode array = (ArrayNode) root;
        if (array.isEmpty()) {
            throw ApiException.badRequest("empty_dataset", "The JSON array is empty; at least one object is required.");
        }
        if (array.size() > maxRows) {
            throw tooManyRows(maxRows);
        }

        LinkedHashSet<String> columnOrder = new LinkedHashSet<>();
        List<Map<String, Object>> rawRows = new ArrayList<>(array.size());

        for (int r = 0; r < array.size(); r++) {
            JsonNode element = array.get(r);
            int rowNumber = r + 1;
            if (element == null || !element.isObject()) {
                throw ApiException.badRequest("invalid_json", "Row " + rowNumber + " must be a JSON object.");
            }
            Map<String, Object> row = new LinkedHashMap<>();
            var fields = element.fields();
            while (fields.hasNext()) {
                var field = fields.next();
                String name = field.getKey() == null ? "" : field.getKey().trim();
                if (name.isEmpty()) {
                    throw ApiException.badRequest("invalid_json", "Row " + rowNumber + " contains an empty column name.");
                }
                if (row.containsKey(name)) {
                    throw ApiException.badRequest("invalid_json", "Row " + rowNumber + " contains duplicate column '" + name + "' after trimming.");
                }
                columnOrder.add(name);
                if (columnOrder.size() > maxColumns) {
                    throw ApiException.badRequest("too_many_columns",
                            "The file has more than " + maxColumns + " columns; the limit is " + maxColumns + ".");
                }
                row.put(name, normalizeJsonValue(field.getValue(), rowNumber, name));
            }
            rawRows.add(row);
        }

        if (columnOrder.isEmpty()) {
            throw ApiException.badRequest("empty_dataset", "The JSON objects contain no columns.");
        }
        return inferAndCoerce(new ArrayList<>(columnOrder), rawRows);
    }

    private Object normalizeJsonValue(JsonNode value, int rowNumber, String column) {
        if (value == null || value.isNull()) {
            return null;
        }
        if (value.isTextual()) {
            String trimmed = value.asText().trim();
            return trimmed.isEmpty() ? null : trimmed;
        }
        if (value.isBoolean()) {
            return value.booleanValue();
        }
        if (value.isNumber()) {
            if (value.isIntegralNumber()) {
                return value.canConvertToLong() ? (Object) value.longValue() : value.bigIntegerValue();
            }
            return value.decimalValue();
        }
        throw ApiException.badRequest("invalid_json",
                "Row " + rowNumber + ", column '" + column + "': nested objects or arrays are not supported; use flat JSON objects.");
    }

    // ---------------------------------------------------------------- inference

    private ParsedDataset inferAndCoerce(List<String> headers, List<Map<String, Object>> rawRows) {
        List<ColumnDef> columns = new ArrayList<>(headers.size());
        for (String name : headers) {
            boolean nullable = false;
            boolean any = false;
            boolean allNumber = true;
            boolean allBoolean = true;
            boolean allDate = true;

            for (Map<String, Object> row : rawRows) {
                Object value = row.get(name);
                if (value == null) {
                    nullable = true;
                    continue;
                }
                any = true;
                if (value instanceof Number) {
                    allBoolean = false;
                    allDate = false;
                } else if (value instanceof Boolean) {
                    allNumber = false;
                    allDate = false;
                } else {
                    String s = value.toString();
                    allBoolean = allBoolean && isBooleanText(s);
                    allNumber = allNumber && isNumberText(s);
                    allDate = allDate && isDateText(s);
                }
            }

            String type;
            if (!any) {
                type = "string";
            } else if (allBoolean) {
                type = "boolean";
            } else if (allNumber) {
                type = "number";
            } else if (allDate) {
                type = "date";
            } else {
                type = "string";
            }
            columns.add(new ColumnDef(name, type, nullable));
        }

        List<Map<String, Object>> rows = new ArrayList<>(rawRows.size());
        for (Map<String, Object> raw : rawRows) {
            Map<String, Object> row = new LinkedHashMap<>();
            for (ColumnDef column : columns) {
                Object value = raw.get(column.name());
                row.put(column.name(), value == null ? null : coerce(value, column.type()));
            }
            rows.add(row);
        }
        return new ParsedDataset(columns, rows);
    }

    private Object coerce(Object value, String type) {
        switch (type) {
            case "number" -> {
                if (value instanceof Number n) {
                    return normalizeNumber(n);
                }
                return normalizeNumber(new BigDecimal(value.toString().trim()));
            }
            case "boolean" -> {
                if (value instanceof Boolean b) {
                    return b;
                }
                return Boolean.parseBoolean(value.toString().trim());
            }
            case "date" -> {
                return value.toString().trim();
            }
            default -> {
                if (value instanceof BigDecimal bd) {
                    return bd.toPlainString();
                }
                if (value instanceof Number n) {
                    return n.toString();
                }
                return value.toString();
            }
        }
    }

    private Object normalizeNumber(Number n) {
        BigDecimal bd;
        if (n instanceof BigDecimal b) {
            bd = b;
        } else if (n instanceof java.math.BigInteger bi) {
            bd = new BigDecimal(bi);
        } else if (n instanceof Double || n instanceof Float) {
            bd = BigDecimal.valueOf(n.doubleValue());
        } else {
            bd = BigDecimal.valueOf(n.longValue());
        }
        bd = bd.stripTrailingZeros();
        if (bd.compareTo(BigDecimal.ZERO) == 0) {
            return 0L;
        }
        if (bd.scale() <= 0 && bd.precision() - bd.scale() <= 18) {
            return bd.longValueExact();
        }
        return bd;
    }

    private boolean isBooleanText(String s) {
        return "true".equalsIgnoreCase(s) || "false".equalsIgnoreCase(s);
    }

    private boolean isNumberText(String s) {
        if (s.isEmpty() || s.length() > MAX_NUMBER_LENGTH) {
            return false;
        }
        try {
            new BigDecimal(s);
            return true;
        } catch (NumberFormatException e) {
            return false;
        }
    }

    private boolean isDateText(String s) {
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

    private ApiException tooManyRows(int maxRows) {
        return ApiException.badRequest("too_many_rows",
                "The file has more than " + maxRows + " data rows; split it or use a smaller sample.");
    }
}
