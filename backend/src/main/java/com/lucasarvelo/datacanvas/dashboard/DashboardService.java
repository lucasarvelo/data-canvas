package com.lucasarvelo.datacanvas.dashboard;

import com.fasterxml.jackson.databind.JsonNode;
import com.lucasarvelo.datacanvas.config.ApiException;
import com.lucasarvelo.datacanvas.dataset.DatasetRepository;
import com.lucasarvelo.datacanvas.dataset.DatasetSummary;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

@Service
public class DashboardService {

    private static final int MAX_NAME = 80;
    private static final int MAX_TITLE = 80;
    private static final int MAX_DESCRIPTION = 400;
    private static final Set<String> LAYOUT_FIELDS = Set.of("x", "y", "w", "h");

    private final DashboardRepository dashboardRepository;
    private final DatasetRepository datasetRepository;
    private final WidgetConfigValidator configValidator;

    public DashboardService(DashboardRepository dashboardRepository,
                            DatasetRepository datasetRepository,
                            WidgetConfigValidator configValidator) {
        this.dashboardRepository = dashboardRepository;
        this.datasetRepository = datasetRepository;
        this.configValidator = configValidator;
    }

    public List<DashboardSummary> list() {
        return dashboardRepository.findAll();
    }

    @Transactional(readOnly = true)
    public DashboardDetail get(UUID id) {
        DashboardSummary summary = dashboardRepository.findById(id)
                .orElseThrow(() -> ApiException.notFound("dashboard_not_found", "Dashboard not found."));
        List<Widget> widgets = dashboardRepository.findWidgets(id);
        List<DatasetSummary> datasets = datasetRepository.findAll();
        return new DashboardDetail(summary.id(), summary.name(), summary.description(), widgets, datasets,
                summary.createdAt(), summary.updatedAt());
    }

    @Transactional
    public DashboardDetail create(DashboardInput input) {
        Map<String, String> errors = new LinkedHashMap<>();
        String name = validateName(input == null ? null : input.name(), errors);
        String description = normalizeDescription(input == null ? null : input.description(), errors);
        if (!errors.isEmpty()) {
            throw ApiException.validation(errors);
        }
        UUID id = UUID.randomUUID();
        dashboardRepository.insertDashboard(id, name, description);
        return get(id);
    }

    @Transactional
    public DashboardDetail update(UUID id, DashboardInput input) {
        requireDashboard(id);
        Map<String, String> errors = new LinkedHashMap<>();
        String name = validateName(input == null ? null : input.name(), errors);
        String description = normalizeDescription(input == null ? null : input.description(), errors);
        if (!errors.isEmpty()) {
            throw ApiException.validation(errors);
        }
        dashboardRepository.updateDashboard(id, name, description);
        return get(id);
    }

    @Transactional
    public void delete(UUID id) {
        requireDashboard(id);
        dashboardRepository.deleteDashboard(id);
    }

    @Transactional
    public Widget createWidget(UUID dashboardId, WidgetInput input) {
        requireDashboard(dashboardId);
        ValidatedWidget validated = validateWidgetInput(input, null);

        WidgetLayout layout = validated.layout() != null
                ? validated.layout()
                : defaultLayout(dashboardId, validated.chartType());

        UUID widgetId = UUID.randomUUID();
        dashboardRepository.insertWidget(widgetId, dashboardId, validated.title(), validated.datasetId(),
                validated.chartType(), validated.config(), layout);
        dashboardRepository.touchDashboard(dashboardId);
        return dashboardRepository.findWidget(widgetId).orElseThrow();
    }

    @Transactional
    public Widget updateWidget(UUID widgetId, WidgetInput input) {
        Widget existing = dashboardRepository.findWidget(widgetId)
                .orElseThrow(() -> ApiException.notFound("widget_not_found", "Widget not found."));
        ValidatedWidget validated = validateWidgetInput(input, existing.layout());
        WidgetLayout layout = validated.layout() != null ? validated.layout() : existing.layout();

        dashboardRepository.updateWidget(widgetId, validated.title(), validated.datasetId(),
                validated.chartType(), validated.config(), layout);
        dashboardRepository.touchDashboard(existing.dashboardId());
        return dashboardRepository.findWidget(widgetId).orElseThrow();
    }

    @Transactional
    public void deleteWidget(UUID widgetId) {
        Widget existing = dashboardRepository.findWidget(widgetId)
                .orElseThrow(() -> ApiException.notFound("widget_not_found", "Widget not found."));
        dashboardRepository.deleteWidget(widgetId);
        dashboardRepository.touchDashboard(existing.dashboardId());
    }

    @Transactional
    public DashboardDetail updateLayout(UUID dashboardId, List<LayoutItem> items) {
        requireDashboard(dashboardId);
        Map<String, String> errors = new LinkedHashMap<>();
        List<WidgetLayout> validatedLayouts = new ArrayList<>();
        if (items == null || items.isEmpty()) {
            errors.put("layout", "Layout must include at least one widget.");
        } else {
            Set<UUID> dashboardWidgetIds = new HashSet<>(dashboardRepository.findWidgetIds(dashboardId));
            Set<UUID> seen = new HashSet<>();
            List<UUID> ids = new ArrayList<>();
            for (int i = 0; i < items.size(); i++) {
                LayoutItem item = items.get(i);
                String path = "layout[" + i + "]";
                if (item == null) {
                    errors.put(path, "Layout item must be an object.");
                    continue;
                }
                UUID widgetId = item.id();
                if (widgetId == null) {
                    errors.put(path + ".id", "Widget id is required.");
                } else if (!seen.add(widgetId)) {
                    errors.put(path + ".id", "Widget id appears more than once in the layout.");
                } else if (!dashboardWidgetIds.contains(widgetId)) {
                    errors.put(path + ".id", "Widget does not belong to this dashboard.");
                }
                ids.add(widgetId);
                WidgetLayout layout = validateRect(item.x(), item.y(), item.w(), item.h(), path, errors);
                validatedLayouts.add(layout);
            }
            if (errors.isEmpty()) {
                for (int i = 0; i < items.size(); i++) {
                    UUID widgetId = ids.get(i);
                    dashboardRepository.updateWidgetLayout(widgetId, dashboardId, validatedLayouts.get(i));
                }
                dashboardRepository.touchDashboard(dashboardId);
            }
        }
        if (!errors.isEmpty()) {
            throw ApiException.validation(errors);
        }
        return get(dashboardId);
    }

    // ------------------------------------------------------------ validation

    private record ValidatedWidget(String title, String chartType, UUID datasetId, WidgetConfig config, WidgetLayout layout) {
    }

    private ValidatedWidget validateWidgetInput(WidgetInput input, WidgetLayout existingLayout) {
        Map<String, String> errors = new LinkedHashMap<>();
        if (input == null) {
            errors.put("widget", "Widget payload is required.");
            throw ApiException.validation(errors);
        }
        String title = input.title() == null ? null : input.title().trim();
        if (title == null || title.isEmpty()) {
            errors.put("title", "Title is required.");
        } else if (title.length() > MAX_TITLE) {
            errors.put("title", "Title must be " + MAX_TITLE + " characters or fewer.");
        }

        String chartType = input.chartType() == null ? null : input.chartType().trim().toUpperCase(Locale.ROOT);
        if (chartType == null || !configValidator.isChartType(chartType)) {
            errors.put("chartType", "Chart type must be one of BAR, LINE, AREA, PIE, KPI, TABLE.");
        }

        UUID datasetId = input.datasetId();
        DatasetSummary dataset = null;
        if (datasetId == null) {
            errors.put("datasetId", "Dataset is required.");
        } else {
            dataset = datasetRepository.findById(datasetId).orElse(null);
            if (dataset == null) {
                errors.put("datasetId", "Dataset not found.");
            }
        }

        WidgetConfig config = null;
        if (chartType != null && configValidator.isChartType(chartType) && dataset != null) {
            config = configValidator.validate(input.config(), chartType, dataset.columns(), errors);
        }

        WidgetLayout layout = null;
        if (input.layout() != null && !input.layout().isNull()) {
            layout = parseLayoutNode(input.layout(), "layout", errors);
        }

        if (!errors.isEmpty()) {
            throw ApiException.validation(errors);
        }
        if (title == null || chartType == null || datasetId == null || config == null) {
            // Defensive: unreachable when errors is empty.
            throw ApiException.validation(Map.of("widget", "Invalid widget payload."));
        }
        return new ValidatedWidget(title, chartType, datasetId, config, layout);
    }

    private WidgetLayout parseLayoutNode(JsonNode node, String path, Map<String, String> errors) {
        if (!node.isObject()) {
            errors.put(path, "Layout must be an object with x, y, w and h.");
            return null;
        }
        node.fieldNames().forEachRemaining(field -> {
            if (!LAYOUT_FIELDS.contains(field)) {
                errors.put(path + "." + field, "Unknown layout field '" + field + "'.");
            }
        });
        Integer x = intField(node, "x", path, errors);
        Integer y = intField(node, "y", path, errors);
        Integer w = intField(node, "w", path, errors);
        Integer h = intField(node, "h", path, errors);
        int before = errors.size();
        WidgetLayout layout = validateRect(x, y, w, h, path, errors);
        return errors.size() == before ? layout : null;
    }

    private Integer intField(JsonNode node, String field, String path, Map<String, String> errors) {
        JsonNode value = node.get(field);
        if (value == null || value.isNull()) {
            errors.put(path + "." + field, "Field '" + field + "' is required.");
            return null;
        }
        if (!value.isIntegralNumber() || !value.canConvertToInt()) {
            errors.put(path + "." + field, "Field '" + field + "' must be an integer.");
            return null;
        }
        return value.intValue();
    }

    private WidgetLayout validateRect(Integer x, Integer y, Integer w, Integer h, String path, Map<String, String> errors) {
        int before = errors.size();
        if (x == null) {
            errors.put(path + ".x", "x is required.");
        } else if (x < 0) {
            errors.put(path + ".x", "x must be zero or greater.");
        }
        if (y == null) {
            errors.put(path + ".y", "y is required.");
        } else if (y < 0) {
            errors.put(path + ".y", "y must be zero or greater.");
        }
        if (w == null) {
            errors.put(path + ".w", "w is required.");
        } else if (w < 3 || w > 12) {
            errors.put(path + ".w", "w must be between 3 and 12 columns.");
        }
        if (h == null) {
            errors.put(path + ".h", "h is required.");
        } else if (h < 1 || h > 12) {
            errors.put(path + ".h", "h must be between 1 and 12 rows.");
        }
        if (errors.size() == before && x != null && w != null && x + w > 12) {
            errors.put(path + ".w", "Widget extends past the 12-column grid (x + w must be <= 12).");
        }
        if (errors.size() != before || x == null || y == null || w == null || h == null) {
            return null;
        }
        return new WidgetLayout(x, y, w, h);
    }

    private String validateName(String raw, Map<String, String> errors) {
        String name = raw == null ? null : raw.trim();
        if (name == null || name.isEmpty()) {
            errors.put("name", "Name is required.");
            return null;
        }
        if (name.length() > MAX_NAME) {
            errors.put("name", "Name must be " + MAX_NAME + " characters or fewer.");
            return null;
        }
        return name;
    }

    private String normalizeDescription(String raw, Map<String, String> errors) {
        if (raw == null) {
            return null;
        }
        String description = raw.trim();
        if (description.isEmpty()) {
            return null;
        }
        if (description.length() > MAX_DESCRIPTION) {
            errors.put("description", "Description must be " + MAX_DESCRIPTION + " characters or fewer.");
            return null;
        }
        return description;
    }

    private void requireDashboard(UUID id) {
        if (!dashboardRepository.exists(id)) {
            throw ApiException.notFound("dashboard_not_found", "Dashboard not found.");
        }
    }

    // ------------------------------------------------------------ default layout

    public static WidgetLayout defaultSizeFor(String chartType) {
        return switch (chartType) {
            case "KPI" -> new WidgetLayout(0, 0, 3, 2);
            case "PIE" -> new WidgetLayout(0, 0, 4, 4);
            case "TABLE" -> new WidgetLayout(0, 0, 12, 5);
            default -> new WidgetLayout(0, 0, 6, 4);
        };
    }

    private WidgetLayout defaultLayout(UUID dashboardId, String chartType) {
        WidgetLayout size = defaultSizeFor(chartType);
        int w = size.w();
        int h = size.h();
        List<WidgetLayout> existing = dashboardRepository.findWidgets(dashboardId).stream()
                .map(Widget::layout)
                .toList();
        int maxBottom = existing.stream().mapToInt(l -> l.y() + l.h()).max().orElse(0);
        for (int y = 0; y <= maxBottom; y++) {
            for (int x = 0; x + w <= 12; x++) {
                if (fits(x, y, w, h, existing)) {
                    return new WidgetLayout(x, y, w, h);
                }
            }
        }
        return new WidgetLayout(0, maxBottom, w, h);
    }

    private static boolean fits(int x, int y, int w, int h, List<WidgetLayout> existing) {
        for (WidgetLayout o : existing) {
            boolean separate = x + w <= o.x() || o.x() + o.w() <= x || y + h <= o.y() || o.y() + o.h() <= y;
            if (!separate) {
                return false;
            }
        }
        return true;
    }

    @SuppressWarnings("unused")
    private static Map<String, Object> unused() {
        return new HashMap<>();
    }
}
