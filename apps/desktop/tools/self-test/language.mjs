// The interface language the self-tests run in: Turkish unless POSTBELL_TEST_LANG names another.
export const TEST_LANGUAGE = process.env.POSTBELL_TEST_LANG ?? "tr";

// WebView2's arguments: `--lang` and `--accept-lang` stand in for Windows' language list.
export const webviewArgs = (...extra) => [...extra, `--lang=${TEST_LANGUAGE}`, `--accept-lang=${TEST_LANGUAGE}`].join(" ");
