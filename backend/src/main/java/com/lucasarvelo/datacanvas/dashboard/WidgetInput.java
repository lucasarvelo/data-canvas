package com.lucasarvelo.datacanvas.dashboard;

import com.fasterxml.jackson.databind.JsonNode;

import java.util.UUID;

public record WidgetInput(
        String title,
        UUID datasetId,
        String chartType,
        JsonNode config,
        JsonNode layout
) {
}
