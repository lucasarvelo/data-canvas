package com.lucasarvelo.datacanvas.dataset;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

public record DatasetSummary(
        UUID id,
        String name,
        String description,
        String sourceType,
        String originalFilename,
        int rowCount,
        int columnCount,
        List<ColumnDef> columns,
        int usedByWidgetCount,
        Instant createdAt,
        Instant updatedAt
) {
}
