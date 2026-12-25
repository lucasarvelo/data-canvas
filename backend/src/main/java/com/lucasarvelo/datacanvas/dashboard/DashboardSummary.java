package com.lucasarvelo.datacanvas.dashboard;

import java.time.Instant;
import java.util.UUID;

public record DashboardSummary(
        UUID id,
        String name,
        String description,
        int widgetCount,
        Instant createdAt,
        Instant updatedAt
) {
}
