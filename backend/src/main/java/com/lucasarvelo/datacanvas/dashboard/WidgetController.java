package com.lucasarvelo.datacanvas.dashboard;

import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.UUID;

@RestController
@RequestMapping("/api/widgets")
public class WidgetController {

    private final DashboardService service;

    public WidgetController(DashboardService service) {
        this.service = service;
    }

    @PutMapping("/{id}")
    public Widget update(@PathVariable UUID id, @RequestBody(required = false) WidgetInput input) {
        return service.updateWidget(id, input);
    }

    @DeleteMapping("/{id}")
    public ResponseEntity<Void> delete(@PathVariable UUID id) {
        service.deleteWidget(id);
        return ResponseEntity.noContent().build();
    }
}
