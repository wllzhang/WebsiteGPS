# Read Xueqiu Stock Quote (`xueqiu.com`)

## Strategy Ladder
1. **`page_fetch`**: uses active browser session cookies for quote JSON.
2. **`dom_extract`**: reads `.stock-name` and `.stock-current` on `/S/:symbol`.
