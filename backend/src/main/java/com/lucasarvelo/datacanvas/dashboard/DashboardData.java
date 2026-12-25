package com.lucasarvelo.datacanvas.dashboard;

import java.util.List;
import java.util.UUID;

public record DashboardData(UUID dashboardId, List<WidgetData> widgets) {
}
