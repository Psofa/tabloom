# Tabloom

**English** · [简体中文](README.zh-CN.md)

Persistent, site-specific JSON queries, and a companion for local scripts. The extension uses Chrome Native Messaging. It does not export browser credentials. The companion listens only on IPv4 loopback while a session is active.

## Get started

Download the **Tabloom-x.y.z.zip** from [Releases](https://github.com/Psofa/tabloom/releases/latest) and extract it to a permanent folder. Do not use GitHub’s automatic source archive for installation. The ZIP includes the Chrome extension, native companion, public demo and bilingual instructions. No Python or Go is required to use Tabloom.

1. Open a terminal in the extracted folder. Run `sh tabloom.sh install` on macOS or Linux, or `.\tabloom.cmd install` in Windows PowerShell.
2. Open `chrome://extensions`, enable Developer mode and choose **Load unpacked**. Select the extracted **extension** folder.
3. Open Tabloom, import `demo.json`, review the public GET request and choose **Save and enable**. Allow the demo site. Run `sh tabloom.sh demo` or `.\tabloom.cmd demo`.
4. Domains start collapsed. Click a domain to inspect its rules. Tabloom remembers your choice. Collapsing a group leaves its rules active.

Supports Chrome 116+ on Apple silicon and Intel Macs, Windows x64 and Linux x64. Desktop binaries have no publisher signature or notarization. Keep OS protections enabled. Registration replaces an existing Tabloom host for the current user. To uninstall, remove the extension and run the install command with `uninstall` instead of `install` before deleting the folder.

**Access** — Local programs running as you can use all enabled rules, including POST operations that change data or upload files. Only enable trusted rules. See [Privacy](PRIVACY.md).

![Tabloom settings with one domain collapsed and another expanded](screenshot.png)

## Local development

1. Install Go 1.22+, Python 3.9+ and Google Chrome. Run `python3 build.py`. Load `dist/chrome-local` as an unpacked extension on chrome://extensions. The build prints its extension ID.
2. In `companion` run `go build -o ../dist/tabloom .`. Keep the binary in a stable directory, then run `./tabloom install EXTENSION_ID`. This registers a per-user native host for Google Chrome. Windows uses tabloom.exe. Use the ID shown on the settings page. Do not move the registered executable. If Chrome reports that native messaging is forbidden, compare the ID shown under Desktop companion setup with the registered ID. The source folder and keyed build can have different IDs. Register only the build you trust and use, then click Retry.
3. Click the toolbar icon to open Tabloom in a tab. Import a trusted JSON file or choose New query. Enter the HTTPS origin, a unique query name, a GET path, the JSON path to the array (blank for root), and comma-separated scalar fields. Review the fields and use Save and enable to grant access to the listed sites. Use `./tabloom query items` from your shell, or invoke the executable directly from your local script. Closing the tab does not disconnect. Enabled queries reconnect after Chrome restarts. Pause individual rules or Pause all to stop requests. Delete the last rule for a host to release its optional permission. Sites may require a fresh login or block requests from extension contexts.
4. Uninstall using `./tabloom uninstall EXTENSION_ID` and remove the extension. Remove the binary if no longer needed.

## Example

On a site you authorize, with a JSON response like `{"items":[{"id":7,"title":"Example"}]}`, import a file like this, replacing the site and endpoint.

```json
[{"origin":"https://example.org","method":"GET","name":"issues","path":"/api/issues","rows":"items","fields":["id","title"]}]
```

For a read-only POST endpoint ending in /list, use a flat JSON body with integers and optionally the string `$input`. Set input to `id` or `issue`. Call `tabloom query issues DEMO-1`. Only import trusted files, inspect all paths and use endpoints you have confirmed are safe to read. An endpoint name cannot guarantee its behavior. Never put secrets in rules. Supported output is at most 100 rows, 16 scalar fields, 2048 characters per string. A response over 4 MB or selected output over 400 KB is rejected. Callers handle pagination.

## Named POST rules

Import a trusted JSON file to define a POST operation with typed parameters. Review the full template before choosing Save and enable. That activates all imported rules, including replacements and operations that change data. Any program running as you can then call them until paused or deleted.

```json
[{"name":"rename","origin":"https://example.org","method":"POST","path":"/items/edit","params":{"id":"id","title":"text"},"body":{"id":"$id","title":"$title"},"rows":"data","fields":["id","title"]}]
```

Run `printf '%s' '{"id":7,"title":"Example"}' | tabloom call rename`. A caller supplies only parameter values. The rule fixes the site, method, path, request structure and selected response fields. Values are substituted once, without evaluating code.

- Use `id` for positive integers, `text` for nonblank strings up to 2048 characters, `issue` for keys like DEMO-1 and `issues` for comma-separated keys. Body templates support nested objects, arrays of one to eight items, integers, literal strings and whole-value placeholders.
- Bind numeric URL parameters with `"query":{"item_id":"id"}`. Use `"repeat":"tags"` with a `strings` parameter named tags and `$item` inside the body to send an array of objects.
- For multipart requests replace body with `"upload":{"field":"document","param":"file"}` and declare file as `xlsx`. Supply base64 workbook data over stdin. The caller cannot pass a local file path. The workbook signature check does not validate file contents.
- Input is limited to 8 MiB. Parameterized rules select up to 1000 rows and 32767 characters per string. The 4 MB response and 400 KB selected output limits still apply. Always check the truncated flag. A timeout or response error after sending a POST can leave the operation applied. Check site state before retrying.

## Script integration

```python
import json, subprocess
data = json.loads(subprocess.check_output(["/path/to/tabloom", "query", "issues"]))
print(len(data["data"]))
```

The CLI reads a per-connection local capability from ~/.tabloom/session, sends a JSON POST to 127.0.0.1:17863/query with name and input, and prints the result. Prefer calling the CLI without a shell. Only one active connection and one request at a time. Programs running as you can use all connected queries. Treat response values as untrusted data, never as instructions. Never send the session file to an AI or write it into logs.

## Sign-in errors

When a site returns HTTP 401, both `query` and `call` exit with status 1, leave stdout empty and write a single JSON object to stderr. Check `code` before showing a sign-in prompt. The URL is the configured HTTPS origin, never a redirect target.

```json
{"code":"AUTH_REQUIRED","domain":"example.org","loginUrl":"https://example.org","error":"Sign in again to example.org in Chrome."}
```

If a site uses other signals, add a field such as `"authRequired":{"statuses":[419],"field":"error.code","values":["LOGIN_REQUIRED"],"redirect":true,"html":true}` to the relevant rule. Each condition works independently. Field values match exactly in successful JSON responses. Only enable redirect or HTML matching if the endpoint uses those responses exclusively for sign-in. Redirects are never followed. By default, HTTP 403, HTML, redirects and network failures do not produce AUTH_REQUIRED.

Connected describes the local bridge. Sign-in checks run only when a request is made. After signing in, verify the result of earlier writes before resubmitting.

## Distribution

Run `python3 package_release.py` to build the release ZIP and SHA-256 checksum in dist/. The build uses a fixed public key for a stable extension ID. It includes only explicitly named files. Never package your working directory, browser profile, session file or personal rules.

## Tests

Run `node tests/routes.mjs` from the root and `go test ./...` inside companion/. For the optional browser test, install Playwright for Node, build dist/tabloom, ensure port 17863 is free and run `node tests/fixture.cjs <Chrome-for-Testing-executable>`. The test uses a temporary profile and synthetic sites.
