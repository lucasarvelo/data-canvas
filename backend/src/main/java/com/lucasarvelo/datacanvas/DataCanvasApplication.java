package com.lucasarvelo.datacanvas;

import com.lucasarvelo.datacanvas.config.AppProperties;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.boot.context.properties.EnableConfigurationProperties;

@SpringBootApplication
@EnableConfigurationProperties(AppProperties.class)
public class DataCanvasApplication {

    public static void main(String[] args) {
        SpringApplication.run(DataCanvasApplication.class, args);
    }
}
