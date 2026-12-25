package com.lucasarvelo.datacanvas;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.lucasarvelo.datacanvas.config.ApiException;
import com.lucasarvelo.datacanvas.dataset.ColumnDef;
import com.lucasarvelo.datacanvas.dataset.DatasetParser;
import com.lucasarvelo.datacanvas.dataset.ParsedDataset;
import org.junit.jupiter.api.Test;

import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assertions.assertThrows;

class DatasetParserTest {

    private final DatasetParser parser = new DatasetParser(new ObjectMapper());

    private ParsedDataset csv(String content) {
        return parser.parse(DatasetParser.Format.CSV, content.getBytes(StandardCharsets.UTF_8), 1000, 50);
    }

    private ParsedDataset json(String content) {
        return parser.parse(DatasetParser.Format.JSON, content.getBytes(StandardCharsets.UTF_8), 1000, 50);
    }

    private ApiException expectError(String code, java.util.concurrent.Callable<ParsedDataset> call) {
        ApiException ex = assertThrows(ApiException.class, call::call);
        assertThat(ex.getCode()).isEqualTo(code);
        assertThat(ex.getStatus().value()).isEqualTo(400);
        return ex;
    }

    @Test
    void infersTypesTrimsValuesAndTracksNullability() {
        String content = " name , amount , active , joined , note \n"
                + " Alice , 12.5 , true , 2025-01-02 , hi \n"
                + "Bob,3,false,2025-02-03,\n"
                + "Cara,,TRUE,2025-02-04,ok\n";
        ParsedDataset parsed = csv(content);

        assertThat(parsed.columns()).containsExactly(
                new ColumnDef("name", "string", false),
                new ColumnDef("amount", "number", true),
                new ColumnDef("active", "boolean", false),
                new ColumnDef("joined", "date", false),
                new ColumnDef("note", "string", true)
        );
        assertThat(parsed.rows()).hasSize(3);
        assertThat(parsed.rows().get(0))
                .containsEntry("name", "Alice")
                .containsEntry("active", true)
                .containsEntry("joined", "2025-01-02")
                .containsEntry("note", "hi");
        assertThat(parsed.rows().get(0).get("amount")).isEqualTo(new BigDecimal("12.5"));
        assertThat(parsed.rows().get(1).get("note")).isNull();
        assertThat(parsed.rows().get(1).get("amount")).isEqualTo(3L);
        assertThat(parsed.rows().get(2).get("amount")).isNull();
    }

    @Test
    void handlesBomQuotedCommasAndEscapedQuotes() {
        String content = "\uFEFFid,description,value\n"
                + "1,\"A, B\",10\n"
                + "2,\"He said \"\"hi\"\"\",20\n"
                + "3,short\n";
        ParsedDataset parsed = csv(content);

        assertThat(parsed.columns()).extracting(ColumnDef::name).containsExactly("id", "description", "value");
        assertThat(parsed.columns()).extracting(ColumnDef::type).containsExactly("number", "string", "number");
        assertThat(parsed.rows().get(0).get("description")).isEqualTo("A, B");
        assertThat(parsed.rows().get(1).get("description")).isEqualTo("He said \"hi\"");
        assertThat(parsed.rows().get(2).get("value")).isNull();
    }

    @Test
    void treatsNumericWithLeadingZerosAndScientificNotationAsNumbers() {
        ParsedDataset parsed = csv("code,ratio,zero\n0007,1e3,0.00\n");
        assertThat(parsed.columns()).extracting(ColumnDef::type).containsExactly("number", "number", "number");
        assertThat(parsed.rows().get(0)).containsEntry("code", 7L).containsEntry("ratio", 1000L).containsEntry("zero", 0L);
    }

    @Test
    void fallsBackToStringForMixedOrInvalidValues() {
        ParsedDataset parsed = csv("mixed,baddate,notbool\n1,2025-13-40,yes\nx,2025-01-01,no\n");
        assertThat(parsed.columns()).extracting(ColumnDef::type).containsExactly("string", "string", "string");
        assertThat(parsed.rows().get(0).get("mixed")).isEqualTo("1");
    }

    @Test
    void rejectsMalformedCsv() {
        ApiException ex = expectError("invalid_csv", () -> csv("a,b\n\"unclosed,1\n"));
        assertThat(ex.getMessage()).containsIgnoringCase("csv");
        expectError("invalid_csv", () -> csv("a,b\n1,2,3\n"));
    }

    @Test
    void rejectsEmptyHeaderOnlyDuplicatesAndBlankHeaders() {
        expectError("empty_dataset", () -> csv("a,b\n"));
        expectError("empty_file", () -> csv(""));
        expectError("invalid_csv", () -> csv("a,a\n1,2\n"));
        expectError("invalid_csv", () -> csv("a, ,b\n1,2,3\n"));
    }

    @Test
    void rejectsTooManyRowsAndColumns() {
        StringBuilder manyRows = new StringBuilder("id\n");
        for (int i = 0; i < 11; i++) {
            manyRows.append(i).append('\n');
        }
        ApiException ex = assertThrows(ApiException.class,
                () -> parser.parse(DatasetParser.Format.CSV, manyRows.toString().getBytes(StandardCharsets.UTF_8), 10, 50));
        assertThat(ex.getCode()).isEqualTo("too_many_rows");

        ApiException cols = assertThrows(ApiException.class,
                () -> parser.parse(DatasetParser.Format.CSV, "a,b,c\n1,2,3\n".getBytes(StandardCharsets.UTF_8), 10, 2));
        assertThat(cols.getCode()).isEqualTo("too_many_columns");
    }

    @Test
    void rejectsInvalidUtf8AndBinaryContent() {
        byte[] invalid = new byte[]{(byte) 0xC3, (byte) 0x28};
        ApiException ex = assertThrows(ApiException.class, () -> parser.parse(DatasetParser.Format.CSV, invalid, 10, 10));
        assertThat(ex.getCode()).isEqualTo("invalid_encoding");

        byte[] binary = new byte[]{'a', ',', 'b', '\n', 0, 1, 2};
        ApiException binaryEx = assertThrows(ApiException.class, () -> parser.parse(DatasetParser.Format.CSV, binary, 10, 10));
        assertThat(binaryEx.getCode()).isEqualTo("invalid_file");
    }

    @Test
    void parsesJsonArrayWithUnionOfColumnsAndTypeInference() {
        String content = """
                [
                  {"region": "Norte", "revenue": 1200, "active": true, "day": "2025-01-02", "note": "  first  "},
                  {"region": "Sur", "revenue": 1500.5, "active": false, "day": "2025-01-03"},
                  {"region": "Este", "revenue": 900, "active": true, "day": "2025-01-04", "note": null, "extra": "x"}
                ]
                """;
        ParsedDataset parsed = json(content);
        assertThat(parsed.columns()).containsExactly(
                new ColumnDef("region", "string", false),
                new ColumnDef("revenue", "number", false),
                new ColumnDef("active", "boolean", false),
                new ColumnDef("day", "date", false),
                new ColumnDef("note", "string", true),
                new ColumnDef("extra", "string", true)
        );
        assertThat(parsed.rows()).hasSize(3);
        assertThat(parsed.rows().get(0).get("note")).isEqualTo("first");
        assertThat(parsed.rows().get(0).get("revenue")).isEqualTo(1200L);
        assertThat(parsed.rows().get(1).get("revenue")).isEqualTo(new BigDecimal("1500.5"));
        assertThat(parsed.rows().get(2).get("note")).isNull();
    }

    @Test
    void rejectsBadJsonShapesAndNestedValues() {
        expectError("invalid_json", () -> json("{\"a\": 1}"));
        expectError("invalid_json", () -> json("[1, 2]"));
        expectError("invalid_json", () -> json("[{\"a\": 1}, \"oops\"]"));
        expectError("invalid_json", () -> json("[{\"a\": {\"nested\": 1}}]"));
        expectError("invalid_json", () -> json("[{\"a\": [1,2]}]"));
        expectError("invalid_json", () -> json("not json"));
        expectError("empty_file", () -> json(""));
        expectError("empty_dataset", () -> json("[]"));
        expectError("empty_dataset", () -> json("[{}]"));
    }

    @Test
    void jsonRejectsDuplicateKeysAndEmptyColumnNames() {
        // Strict duplicate detection is on; the parser reports malformed JSON for duplicate keys.
        ApiException dup = assertThrows(ApiException.class, () -> json("[{\"a\":1,\"a\":2}]"));
        assertThat(dup.getCode()).isEqualTo("invalid_json");

        ApiException empty = assertThrows(ApiException.class, () -> json("[{\" \": 1}]"));
        assertThat(empty.getCode()).isEqualTo("invalid_json");
    }

    @Test
    void jsonStringValuesThatLookNumericCoerceToNumbers() {
        ParsedDataset parsed = json("[{\"amount\": \"10.5\", \"count\": 2}, {\"amount\": \"20\", \"count\": 3}]");
        assertThat(parsed.columns()).extracting(ColumnDef::type).containsExactly("number", "number");
        assertThat(parsed.rows().get(0).get("amount")).isEqualTo(new BigDecimal("10.5"));
        assertThat(parsed.rows().get(1).get("amount")).isEqualTo(20L);
    }

    @Test
    void detectsFormatFromFilename() {
        assertThat(DatasetParser.formatFor("data.CSV")).isEqualTo(DatasetParser.Format.CSV);
        assertThat(DatasetParser.formatFor("data.json")).isEqualTo(DatasetParser.Format.JSON);
        assertThat(DatasetParser.formatFor("data.txt")).isNull();
        assertThat(DatasetParser.formatFor(null)).isNull();
    }

    @Test
    void rowValuesCanBeReadByColumn() {
        ParsedDataset parsed = csv("a,b\n1,x\n2,y\n");
        List<Map<String, Object>> rows = parsed.rows();
        assertThat(rows.get(0)).containsEntry("a", 1L).containsEntry("b", "x");
        assertThat(rows.get(1)).containsEntry("a", 2L).containsEntry("b", "y");
    }
}
