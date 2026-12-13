routerAdd("GET", "/api/revisit/config", (e) => {
  const service = require(`${__hooks}/revisit.js`);
  return e.json(200, { application: "revisit", version: 1, registration: service.registration() });
});

routerAdd("POST", "/api/revisit/register", (e) => {
  e.response.header().set("Cache-Control", "no-store");
  const service = require(`${__hooks}/revisit.js`);
  return service.register(e);
}, $apis.bodyLimit(8192));

routerAdd("GET", "/api/revisit/account", (e) => require(`${__hooks}/revisit.js`).account(e), $apis.requireAuth("users"));
routerAdd("PATCH", "/api/revisit/account", (e) => require(`${__hooks}/revisit.js`).updateAccount(e),
  $apis.requireAuth("users"), $apis.bodyLimit(8192));

routerAdd("GET", "/api/revisit/index", (e) => require(`${__hooks}/revisit.js`).index(e), $apis.requireAuth("users"));
routerAdd("GET", "/api/revisit/record", (e) => require(`${__hooks}/revisit.js`).get(e), $apis.requireAuth("users"));
routerAdd("PUT", "/api/revisit/record", (e) => require(`${__hooks}/revisit.js`).put(e), $apis.requireAuth("users"), $apis.bodyLimit(48 * 1024 * 1024));
routerAdd("GET", "/api/revisit/collections", (e) => require(`${__hooks}/revisit.js`).list(e), $apis.requireAuth("users"));
routerAdd("POST", "/api/revisit/collections", (e) => require(`${__hooks}/revisit.js`).publish(e), $apis.requireAuth("users"), $apis.bodyLimit(32768));
routerAdd("GET", "/api/revisit/collections/{id}/pack", (e) => require(`${__hooks}/revisit.js`).sharedPack(e), $apis.requireAuth("users"));
routerAdd("DELETE", "/api/revisit/collections/{id}", (e) => require(`${__hooks}/revisit.js`).unpublish(e), $apis.requireAuth("users"));
