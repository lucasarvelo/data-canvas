package com.lucasarvelo.datacanvas.dashboard;

import com.fasterxml.jackson.annotation.JsonInclude;

import java.util.List;

@JsonInclude(JsonInclude.Include.NON_NULL)
public record WidgetConfig(
        String dimension,
        @JsonInclude(JsonInclude.Include.NON_EMPTY) List<Metric> metrics,
        @JsonInclude(JsonInclude.Include.NON_EMPTY) List<Filter> filters,
        Sort sort,
        Integer limit,
        @JsonInclude(JsonInclude.Include.NON_EMPTY) List<String> tableColumns
) {

    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record Metric(String key, String label, String column, String aggregation) {
    }

    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record Filter(String column, String operator, Object value) {
    }

    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record Sort(String by, String direction) {
    }
}
