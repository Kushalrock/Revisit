migrate((app) => {
  const users = app.findCollectionByNameOrId("users");
  users.createRule = null;
  users.listRule = "id = @request.auth.id";
  users.viewRule = "id = @request.auth.id";
  app.save(users);

  const settings = app.settings();
  settings.rateLimits.enabled = true;
  settings.rateLimits.rules = [
    { label: "*:auth", audience: "", duration: 10, maxRequests: 12 },
    { label: "/api/revisit/register", audience: "", duration: 60, maxRequests: 8 },
    { label: "/api/revisit/", audience: "", duration: 10, maxRequests: 300 },
  ];
  app.save(settings);
}, () => {});
