// Set this to the Google Sheets "Publish to web" CSV link for the bolo bao sheet.
// This URL is public by design; do not put passwords or API keys here.
//
// In Google Sheets: File -> Share -> Publish to web -> select the tab -> CSV -> Publish.
(function (root) {
  const config = {
    csvUrl: 'https://docs.google.com/spreadsheets/d/e/2PACX-1vRHMcT6XgRC3O1cQzKsT6iD7KpgSscWiQDGb2qdm8qoq35N47GCCktsCUQkJpFy_-yghNQjvJeTlRrb/pub?output=csv',
    imagesDir: 'images/'
  };
  root.BOLO_BAO_CONFIG = config;
  if (typeof module !== 'undefined' && module.exports) module.exports = config;
})(typeof window !== 'undefined' ? window : globalThis);
