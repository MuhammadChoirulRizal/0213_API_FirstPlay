const express = require('express');
const swaggerDocument = require('./openapi.json');

const router = express.Router();
const swaggerCDN = 'https://cdn.jsdelivr.net/npm/swagger-ui-dist@5.36.0';

router.get('/openapi.json', (_req, res) => {
  res.json(swaggerDocument);
});

router.get('/api-docs', (_req, res) => {
  res.type('html').send(`<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>FirstPlay REST API - Swagger UI</title>
  <link rel="stylesheet" href="${swaggerCDN}/swagger-ui.css" />
</head>
<body>
  <div id="swagger-ui"></div>
  <script src="${swaggerCDN}/swagger-ui-bundle.js"></script>
  <script>
    window.onload = function () {
      SwaggerUIBundle({
        url: "/openapi.json",
        dom_id: "#swagger-ui",
        deepLinking: true,
        persistAuthorization: true,
        validatorUrl: null
      });
    };
  </script>
</body>
</html>`);
});

module.exports = router;
