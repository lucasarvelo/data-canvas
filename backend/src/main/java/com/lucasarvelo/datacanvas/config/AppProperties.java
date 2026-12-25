package com.lucasarvelo.datacanvas.config;

import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties(prefix = "app")
public record AppProperties(Upload upload, Seed seed) {

    public record Upload(long maxBytes, int maxRows, int maxColumns) {
    }

    public record Seed(boolean enabled) {
    }

    public long maxBytes() {
        return upload != null && upload.maxBytes() > 0 ? upload.maxBytes() : 10L * 1024 * 1024;
    }

    public int maxRows() {
        return upload != null && upload.maxRows() > 0 ? upload.maxRows() : 50_000;
    }

    public int maxColumns() {
        return upload != null && upload.maxColumns() > 0 ? upload.maxColumns() : 100;
    }

    public boolean seedEnabled() {
        return seed == null || seed.enabled();
    }

    public String maxMegabytesLabel() {
        return String.format("%.0f", maxBytes() / (1024.0 * 1024.0));
    }
}
