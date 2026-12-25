package com.lucasarvelo.datacanvas.dashboard;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.UUID;

@RestController
@RequestMapping("/api/dashboards")
public class DashboardController {

    private final DashboardService service;
    private final WidgetQueryService queryService;

    public DashboardController(DashboardService service, WidgetQueryService queryService) {
        this.service = service;
        this.queryService = queryService;
    }

    @GetMapping
    public List<DashboardSummary> list() {
        return service.list();
    }

    @PostMapping
    public ResponseEntity<DashboardDetail> create(@RequestBody(required = false) DashboardInput input) {
        return ResponseEntity.status(HttpStatus.CREATED).body(service.create(input));
    }

    @GetMapping("/{id}")
    public DashboardDetail get(@PathVariable UUID id) {
        return service.get(id);
    }

    @PutMapping("/{id}")
    public DashboardDetail update(@PathVariable UUID id, @RequestBody(required = false) DashboardInput input) {
        return service.update(id, input);
    }

    @DeleteMapping("/{id}")
    public ResponseEntity<Void> delete(@PathVariable UUID id) {
        service.delete(id);
        return ResponseEntity.noContent().build();
    }

    @PostMapping("/{id}/widgets")
    public ResponseEntity<Widget> createWidget(@PathVariable UUID id, @RequestBody(required = false) WidgetInput input) {
        return ResponseEntity.status(HttpStatus.CREATED).body(service.createWidget(id, input));
    }

    @PutMapping("/{id}/layout")
    public DashboardDetail updateLayout(@PathVariable UUID id, @RequestBody(required = false) List<LayoutItem> items) {
        return service.updateLayout(id, items);
    }

    @GetMapping("/{id}/data")
    public DashboardData data(@PathVariable UUID id) {
        return queryService.getDashboardData(id);
    }
}
