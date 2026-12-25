package com.lucasarvelo.datacanvas.dashboard;

import java.time.Instant;
import java.util.UUID;

public record Widget(
        UUID id,
        UUID dashboardId,
        String title,
        UUID datasetId,
        String chartType,
        WidgetConfig config,
        WidgetLayout layout,
        Instant createdAt,
        Instant updatedAt
) {
}
