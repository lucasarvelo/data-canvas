package com.lucasarvelo.datacanvas.dashboard;

import com.fasterxml.jackson.annotation.JsonInclude;

import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * Computed data for a single widget. Only the fields relevant to the widget type are populated;
 * "error" is set when a widget could not be computed so one bad widget never fails the dashboard.
 */
@JsonInclude(JsonInclude.Include.NON_NULL)
public record WidgetData(
        UUID widgetId,
        String chartType,
        List<String> labels,
        List<Series> series,
        Kpi kpi,
        List<String> columns,
        List<Map<String, Object>> rows,
        Long totalRows,
        String error
) {

    public record Series(String key, String name, List<Number> values) {
    }

    public record Kpi(Number value, String label) {
    }

    public static WidgetData error(UUID widgetId, String chartType, String message) {
        return new WidgetData(widgetId, chartType, null, null, null, null, null, null, message);
    }
}
