package com.lucasarvelo.datacanvas.dataset;

import java.util.List;
import java.util.Map;
import java.util.UUID;

public record RowsPage(
        UUID datasetId,
        List<String> columns,
        List<Map<String, Object>> rows,
        long total,
        int page,
        int size,
        String search
) {
}
