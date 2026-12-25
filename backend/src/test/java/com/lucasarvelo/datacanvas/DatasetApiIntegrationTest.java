package com.lucasarvelo.datacanvas;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

import java.nio.charset.StandardCharsets;
import java.util.Arrays;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

class DatasetApiIntegrationTest extends AbstractIntegrationTest {

    @Autowired
    MockMvc mockMvc;

    @Autowired
    ObjectMapper objectMapper;

    private static final String CSV = """
            region,revenue,active,joined,note
            Norte,100,true,2025-01-10,"first, quoted"
            Sur,200.5,false,2025-01-11,
            Este,300,true,2025-01-12,third
            Norte,50,true,2025-01-13,fourth
            Sur,25,false,2025-01-14,fifth
            """;

    private JsonNode body(MvcResult result) throws Exception {
        return objectMapper.readTree(result.getResponse().getContentAsString());
    }

    private MockMultipartFile csvFile(String filename, String content) {
        return new MockMultipartFile("file", filename, "text/csv", content.getBytes(StandardCharsets.UTF_8));
    }

    @Test
    void uploadsCsvWithInferredSchemaPreviewPagingAndSearch() throws Exception {
        MvcResult upload = mockMvc.perform(multipart("/api/datasets/upload")
                        .file(csvFile("quarterly_sales.csv", CSV))
                        .param("name", "  Quarterly Upload  ")
                        .param("description", " Uploaded test data "))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.name").value("Quarterly Upload"))
                .andExpect(jsonPath("$.description").value("Uploaded test data"))
                .andExpect(jsonPath("$.sourceType").value("UPLOAD_CSV"))
                .andExpect(jsonPath("$.originalFilename").value("quarterly_sales.csv"))
                .andExpect(jsonPath("$.rowCount").value(5))
                .andExpect(jsonPath("$.columnCount").value(5))
                .andExpect(jsonPath("$.usedByWidgetCount").value(0))
                .andExpect(jsonPath("$.columns[0].name").value("region"))
                .andExpect(jsonPath("$.columns[1].type").value("number"))
                .andExpect(jsonPath("$.columns[2].type").value("boolean"))
                .andExpect(jsonPath("$.columns[3].type").value("date"))
                .andExpect(jsonPath("$.columns[4].nullable").value(true))
                .andReturn();
        String id = body(upload).get("id").asText();

        mockMvc.perform(get("/api/datasets/" + id))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.preview.length()").value(5))
                .andExpect(jsonPath("$.preview[0].region").value("Norte"))
                .andExpect(jsonPath("$.preview[0].revenue").value(100))
                .andExpect(jsonPath("$.preview[0].active").value(true))
                .andExpect(jsonPath("$.preview[0].note").value("first, quoted"))
                .andExpect(jsonPath("$.preview[1].note").doesNotExist());

        mockMvc.perform(get("/api/datasets/" + id + "/rows").param("page", "0").param("size", "2"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.total").value(5))
                .andExpect(jsonPath("$.rows.length()").value(2))
                .andExpect(jsonPath("$.columns[0]").value("region"))
                .andExpect(jsonPath("$.rows[0].region").value("Norte"))
                .andExpect(jsonPath("$.rows[1].region").value("Sur"));

        mockMvc.perform(get("/api/datasets/" + id + "/rows").param("page", "2").param("size", "2"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.rows.length()").value(1))
                .andExpect(jsonPath("$.rows[0].region").value("Sur"));

        // Server-side case-insensitive search across values.
        mockMvc.perform(get("/api/datasets/" + id + "/rows").param("search", "NORTE"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.total").value(2))
                .andExpect(jsonPath("$.rows.length()").value(2))
                .andExpect(jsonPath("$.search").value("NORTE"));

        mockMvc.perform(get("/api/datasets/" + id + "/rows").param("search", "fourth"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.total").value(1))
                .andExpect(jsonPath("$.rows[0].revenue").value(50));

        mockMvc.perform(get("/api/datasets/" + id + "/rows").param("search", "no-such-value"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.total").value(0))
                .andExpect(jsonPath("$.rows.length()").value(0));
    }

    @Test
    void searchEscapesLikeWildcards() throws Exception {
        String content = "label\n100%\n100x\na_b\naxb\n";
        MvcResult upload = mockMvc.perform(multipart("/api/datasets/upload").file(csvFile("wild.csv", content)))
                .andExpect(status().isCreated())
                .andReturn();
        String id = body(upload).get("id").asText();
        assertThat(body(upload).get("name").asText()).isEqualTo("wild");

        mockMvc.perform(get("/api/datasets/" + id + "/rows").param("search", "100%"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.total").value(1))
                .andExpect(jsonPath("$.rows[0].label").value("100%"));

        mockMvc.perform(get("/api/datasets/" + id + "/rows").param("search", "a_b"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.total").value(1))
                .andExpect(jsonPath("$.rows[0].label").value("a_b"));

        mockMvc.perform(get("/api/datasets/" + id + "/rows").param("search", "a%"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.total").value(0));
    }

    @Test
    void uploadsJsonArrayAndDerivesNameFromFilename() throws Exception {
        String json = """
                [
                  {"region":"Norte","revenue":1200,"active":true,"day":"2025-01-02","note":" first "},
                  {"region":"Sur","revenue":1500.5,"active":false,"day":"2025-01-03"},
                  {"region":"Este","revenue":900,"active":true,"day":"2025-01-04","extra":"x"}
                ]
                """;
        MockMultipartFile file = new MockMultipartFile("file", "regional_notes.json", "application/json", json.getBytes(StandardCharsets.UTF_8));
        MvcResult upload = mockMvc.perform(multipart("/api/datasets/upload").file(file))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.sourceType").value("UPLOAD_JSON"))
                .andExpect(jsonPath("$.name").value("regional notes"))
                .andExpect(jsonPath("$.rowCount").value(3))
                .andExpect(jsonPath("$.columnCount").value(6))
                .andExpect(jsonPath("$.columns[1].type").value("number"))
                .andExpect(jsonPath("$.columns[2].type").value("boolean"))
                .andExpect(jsonPath("$.columns[3].type").value("date"))
                .andExpect(jsonPath("$.columns[5].nullable").value(true))
                .andReturn();
        String id = body(upload).get("id").asText();

        mockMvc.perform(get("/api/datasets/" + id))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.preview[0].note").value("first"))
                .andExpect(jsonPath("$.preview[1].revenue").value(1500.5));
    }

    @Test
    void rejectsUnsupportedEmptyAndMalformedUploads() throws Exception {
        MockMultipartFile txt = new MockMultipartFile("file", "notes.txt", "text/plain", "hello".getBytes(StandardCharsets.UTF_8));
        mockMvc.perform(multipart("/api/datasets/upload").file(txt))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error").value("unsupported_file_type"))
                .andExpect(jsonPath("$.message").exists());

        MockMultipartFile empty = new MockMultipartFile("file", "empty.csv", "text/csv", new byte[0]);
        mockMvc.perform(multipart("/api/datasets/upload").file(empty))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error").value("empty_file"));

        mockMvc.perform(multipart("/api/datasets/upload").file(csvFile("broken.csv", "a,b\n\"unclosed,1\n")))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error").value("invalid_csv"));

        MockMultipartFile badJson = new MockMultipartFile("file", "bad.json", "application/json", "{\"not\":\"an array\"}".getBytes(StandardCharsets.UTF_8));
        mockMvc.perform(multipart("/api/datasets/upload").file(badJson))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error").value("invalid_json"));

        MockMultipartFile nestedJson = new MockMultipartFile("file", "nested.json", "application/json", "[{\"a\":{\"b\":1}}]".getBytes(StandardCharsets.UTF_8));
        mockMvc.perform(multipart("/api/datasets/upload").file(nestedJson))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error").value("invalid_json"));

        mockMvc.perform(multipart("/api/datasets/upload").file(csvFile("ok.csv", "a\n1\n")).param("name", "   "))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error").value("validation_error"))
                .andExpect(jsonPath("$.fieldErrors.name").exists());

        // Multipart request with no file part.
        mockMvc.perform(multipart("/api/datasets/upload").param("name", "no file"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error").value("missing_file"))
                .andExpect(jsonPath("$.fieldErrors.file").exists());
    }

    @Test
    void rejectsOversizedFilesAndTooManyRows() throws Exception {
        byte[] huge = new byte[10 * 1024 * 1024 + 1];
        Arrays.fill(huge, (byte) 'a');
        MockMultipartFile hugeFile = new MockMultipartFile("file", "huge.csv", "text/csv", huge);
        mockMvc.perform(multipart("/api/datasets/upload").file(hugeFile))
                .andExpect(status().isPayloadTooLarge())
                .andExpect(jsonPath("$.error").value("file_too_large"));

        StringBuilder manyRows = new StringBuilder("id\n");
        for (int i = 0; i < 50_001; i++) {
            manyRows.append(i).append('\n');
        }
        mockMvc.perform(multipart("/api/datasets/upload").file(csvFile("many.csv", manyRows.toString())))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error").value("too_many_rows"));
    }

    @Test
    void validatesRowsParametersAndUnknownIds() throws Exception {
        MvcResult upload = mockMvc.perform(multipart("/api/datasets/upload").file(csvFile("paging.csv", "a\n1\n2\n")))
                .andExpect(status().isCreated())
                .andReturn();
        String id = body(upload).get("id").asText();

        mockMvc.perform(get("/api/datasets/" + id + "/rows").param("size", "0"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error").value("invalid_page_size"));
        mockMvc.perform(get("/api/datasets/" + id + "/rows").param("size", "101"))
                .andExpect(status().isBadRequest());
        mockMvc.perform(get("/api/datasets/" + id + "/rows").param("page", "-1"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error").value("invalid_page"));

        String missing = "00000000-0000-0000-0000-000000000000";
        mockMvc.perform(get("/api/datasets/" + missing))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.error").value("dataset_not_found"));
        mockMvc.perform(get("/api/datasets/" + missing + "/rows"))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.error").value("dataset_not_found"));
        mockMvc.perform(delete("/api/datasets/" + missing))
                .andExpect(status().isNotFound());
        mockMvc.perform(get("/api/datasets/not-a-uuid"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error").value("invalid_parameter"));
    }

    @Test
    void deletesUnusedDataset() throws Exception {
        MvcResult upload = mockMvc.perform(multipart("/api/datasets/upload").file(csvFile("temp.csv", "a\n1\n")))
                .andExpect(status().isCreated())
                .andReturn();
        String id = body(upload).get("id").asText();

        mockMvc.perform(get("/api/datasets"))
                .andExpect(status().isOk());

        mockMvc.perform(delete("/api/datasets/" + id))
                .andExpect(status().isNoContent());
        mockMvc.perform(get("/api/datasets/" + id))
                .andExpect(status().isNotFound());

        String list = mockMvc.perform(get("/api/datasets"))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        assertThat(list).doesNotContain(id);
    }

    @Test
    void unknownApiPathReturnsJson404NotIndexHtml() throws Exception {
        mockMvc.perform(get("/api/does-not-exist").accept(MediaType.APPLICATION_JSON))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.error").value("not_found"));
    }
}
