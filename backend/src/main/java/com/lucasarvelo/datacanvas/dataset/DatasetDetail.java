package com.lucasarvelo.datacanvas.dataset;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;

public record DatasetDetail(
        UUID id,
        String name,
        String description,
        String sourceType,
        String originalFilename,
        int rowCount,
        int columnCount,
        List<ColumnDef> columns,
        List<Map<String, Object>> preview,
        int usedByWidgetCount,
        Instant createdAt,
        Instant updatedAt
) {
}
