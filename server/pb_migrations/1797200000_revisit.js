migrate((app) => {
  app.db().newQuery(`
    CREATE TABLE revisit_records (
      owner TEXT NOT NULL, entity TEXT NOT NULL, stamp TEXT NOT NULL, payload TEXT NOT NULL,
      PRIMARY KEY (owner, entity), FOREIGN KEY (owner) REFERENCES users(id) ON DELETE CASCADE
    );
    CREATE TABLE revisit_collections (
      id TEXT PRIMARY KEY, owner TEXT NOT NULL, title TEXT NOT NULL, author TEXT NOT NULL,
      description TEXT NOT NULL, project TEXT NOT NULL, entries TEXT NOT NULL, updated TEXT NOT NULL,
      FOREIGN KEY (owner) REFERENCES users(id) ON DELETE CASCADE
    );
    CREATE INDEX revisit_collections_updated ON revisit_collections(updated DESC);
  `).execute();
}, (app) => {
  app.db().newQuery("DROP TABLE revisit_collections; DROP TABLE revisit_records;").execute();
});
