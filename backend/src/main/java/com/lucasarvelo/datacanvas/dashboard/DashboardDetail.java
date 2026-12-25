package com.lucasarvelo.datacanvas.dashboard;

import com.lucasarvelo.datacanvas.dataset.DatasetSummary;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

public record DashboardDetail(
        UUID id,
        String name,
        String description,
        List<Widget> widgets,
        List<DatasetSummary> datasets,
        Instant createdAt,
        Instant updatedAt
) {
}
