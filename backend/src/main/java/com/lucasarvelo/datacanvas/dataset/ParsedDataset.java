package com.lucasarvelo.datacanvas.dataset;

import java.util.List;
import java.util.Map;

public record ParsedDataset(List<ColumnDef> columns, List<Map<String, Object>> rows) {
}
