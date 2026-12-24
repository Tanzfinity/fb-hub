// Stands in for `@aws-sdk/client-s3`, an optional add-on that `unzipper` (inside exceljs) loads only
// to read zips from Amazon storage. We never do that and do not install it (see next.config.ts).
export {};
