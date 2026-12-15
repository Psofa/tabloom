# Tabloom

[English](README.md) · **简体中文**

Tabloom 让本地脚本通过 Chrome 向你授权的网站发送请求，只取回规则指定的 JSON 字段。扩展通过 Chrome Native Messaging 与桌面配套程序通信，无需导出浏览器登录凭据。连接期间，配套程序只监听本机 IPv4 回环地址。

## 快速上手

从 [最新发布页](https://github.com/Psofa/tabloom/releases/latest) 下载**Tabloom-版本号.zip**，完整解压到准备长期保留的目录。GitHub 自动生成的 Source code 压缩包只包含源码。安装包内含扩展、桌面配套程序、公开示例和中英文安装说明，无需安装 Python 或 Go。

1. 在解压目录打开终端，按下表运行安装命令。安装会替换当前系统用户已有的 Tabloom 注册信息。安装后请保留目录位置。
2. 打开 `chrome://extensions`，开启「开发者模式」，点击「加载已解压的扩展程序」，选择解压目录中的 `extension` 文件夹。
3. 在 Chrome 扩展菜单打开 Tabloom，点击 **Import rules**，选择 `demo.json`。核对示例中的公开 GET 请求，点击 **Save and enable** 并允许访问示例站点。
4. 等待状态变为 **Connected**，在同一终端运行示例命令。返回的 `data` 中应包含一条 `id` 为 1 的记录。
5. 域名组默认收起，点击域名即可查看规则。Tabloom 会记住展开状态。收起后规则仍然生效，点击 **Pause** 可暂停单条规则，**Pause all** 可暂停全部。

| 操作 | macOS / Linux | Windows PowerShell |
| --- | --- | --- |
| 安装 | `sh tabloom.sh install` | `.\tabloom.cmd install` |
| 运行示例 | `sh tabloom.sh demo` | `.\tabloom.cmd demo` |
| 卸载 | `sh tabloom.sh uninstall` | `.\tabloom.cmd uninstall` |

支持 Chrome 116 及以上版本，适用于搭载 Apple 芯片或 Intel 处理器的 Mac、Windows x64 和 Linux x64。桌面配套程序尚未经过发布者签名或公证，请保持系统安全防护开启。卸载时，先从 Chrome 移除扩展，再运行卸载命令，最后删除解压目录。

**访问权限**　以当前系统用户身份运行的本地程序都可以调用已启用的规则，包括修改数据或上传文件的 POST 操作。只启用你信任的规则。详见[隐私说明（英文）](PRIVACY.md)。

![Tabloom 设置页中，一个域名组已收起，另一个已展开](screenshot.png)

## 本地开发

1. 安装 Go 1.22+、Python 3.9+ 和 Google Chrome。在仓库根目录运行 `python3 build.py`，脚本会输出扩展 ID。在 `chrome://extensions` 加载 `dist/chrome-local`。
2. 进入 `companion` 目录，运行 `go build -o ../dist/tabloom .`。Windows 下将输出文件命名为 `tabloom.exe`。把可执行文件放在固定目录，在该目录运行 `./tabloom install EXTENSION_ID`，将占位符换成设置页 **Desktop companion setup** 显示的实际 ID。
3. 从工具栏打开 Tabloom，导入可信的 JSON 规则文件，或点击 **New query** 新建 GET 查询。填写 HTTPS 站点地址、唯一的查询名、请求路径、响应数组的 JSON 路径（根节点留空）和逗号分隔的标量字段。核对后点击 **Save and enable**，授予对应站点访问权限。
4. 在终端运行 `./tabloom query items`，将 `items` 换成已保存的查询名。关闭标签页后仍可调用，重启 Chrome 后会自动重连。删除某个域名的最后一条规则时，扩展会释放对应站点权限。
5. 卸载时运行 `./tabloom uninstall EXTENSION_ID`，然后移除扩展。不再使用时可以删除可执行文件。

如果 Chrome 提示禁止访问本机消息传递主机，请核对注册的 ID。直接加载源码目录与加载带公钥的构建目录可能得到不同的扩展 ID。用当前版本的实际 ID 重新注册，再点击 **Retry**。部分网站可能要求重新登录，或限制来自扩展的请求。

## 查询示例

假设你获准访问的接口返回 `{"items":[{"id":7,"title":"Example"}]}`，可以导入以下规则。请先替换站点地址和接口路径。

```json
[{"origin":"https://example.org","method":"GET","name":"issues","path":"/api/issues","rows":"items","fields":["id","title"]}]
```

对于路径以 `/list` 结尾的只读 POST 接口，可使用扁平 JSON 请求体，字段值支持整数和可选占位符 `$input`。将 `input` 设为 `id` 或 `issue`。例如，名为 `issues` 且接受 `issue` 输入的规则可用 `tabloom query issues DEMO-1` 调用。请核实接口的实际行为，不要仅凭路径判断是否只读。规则中不要填写密钥。

普通查询最多返回 100 行，每行最多 16 个标量字段，每个字符串最多 2048 个字符。原始响应超过 4 MB 或所选字段输出超过 400 KB 时，请求会报错。分页由调用方处理。

## 带参数的 POST 规则

导入可信的 JSON 文件可定义带参数类型的 POST 操作。点击 **Save and enable** 前请核对完整模板。保存后，本次导入的所有规则都会立即启用，包括覆盖已有名称的规则和会修改数据的操作。暂停或删除规则前，当前系统用户下的程序都可调用它们。

```json
[{"name":"rename","origin":"https://example.org","method":"POST","path":"/items/edit","params":{"id":"id","title":"text"},"body":{"id":"$id","title":"$title"},"rows":"data","fields":["id","title"]}]
```

在 macOS 或 Linux 终端运行 `printf '%s' '{"id":7,"title":"Example"}' | tabloom call rename`。调用方只提供参数值。站点、方法、路径、请求结构和返回字段均由规则固定。占位符只替换一次，输入内容不会作为代码执行。

- `id` 表示正整数，`text` 表示最多 2048 个字符的非空白字符串，`issue` 表示形如 `DEMO-1` 的编号，`issues` 表示多个以逗号分隔的编号。请求体支持嵌套对象、1 至 8 项的数组、整数、固定字符串和占据整个字段值的占位符。
- 使用 `"query":{"item_id":"id"}` 绑定数值型 URL 参数。要发送对象数组，可定义名为 `tags` 的 `strings` 参数，设置 `"repeat":"tags"`，并在请求体中使用 `$item` 引用当前元素。
- 上传工作簿时，用 `"upload":{"field":"document","param":"file"}` 替换 `body`，并将 `file` 声明为 `xlsx`。通过标准输入提供 Base64 编码的工作簿数据。不能直接传入本地文件路径。文件头检查无法验证文件内容。
- 输入上限为 8 MiB。带参数的规则最多返回 1000 行，每个字符串最多 32767 个字符。原始响应 4 MB 和所选字段输出 400 KB 的限制仍然适用。请检查返回值中的 `truncated` 标记。POST 请求超时或响应报错时，操作可能已经生效，重试前请先核实站点上的数据。

## 脚本调用

将示例路径替换为桌面配套程序的实际路径，并确认已启用名为 `issues` 的查询。

```python
import json, subprocess
data = json.loads(subprocess.check_output(["/path/to/tabloom", "query", "issues"]))
print(len(data["data"]))
```

命令行程序从 `~/.tabloom/session` 读取当前连接的本地授权信息，向 `127.0.0.1:17863/query` 发送包含 `name` 和 `input` 的 JSON POST 请求，然后输出结果。建议直接调用可执行文件，避免通过 shell 拼接命令。配套程序同一时间只支持一个活动连接，一次处理一个请求。

网站返回值应当作为不可信数据处理，切勿当作指令执行。请勿将会话文件发送给 AI 或写入日志。

## 登录失效提示

站点返回 HTTP 401 时，`query` 和 `call` 都以退出码 1 结束，标准输出为空，标准错误输出（stderr）只包含一个 JSON 对象。脚本可根据 `code` 提示用户重新登录。`loginUrl` 始终取自规则中配置的 HTTPS 站点地址，不使用响应中的重定向目标。

```json
{"code":"AUTH_REQUIRED","domain":"example.org","loginUrl":"https://example.org","error":"Sign in again to example.org in Chrome."}
```

若站点使用其他信号，可在对应规则中添加 `"authRequired":{"statuses":[419],"field":"error.code","values":["LOGIN_REQUIRED"],"redirect":true,"html":true}`。各条件独立生效，任一匹配即可触发。业务码按成功 JSON 响应中的字段值和类型精确匹配。只有确认接口仅在要求登录时返回跳转或 HTML，才启用对应选项。插件不会跟随跳转。默认情况下，403、HTML、重定向和网络错误均不会触发 AUTH_REQUIRED。

Connected 只表示本机配套程序已连接。插件仅在调用接口时判断是否需要登录。重新登录后，请先核对之前的写入结果再决定是否提交。

## 打包

运行 `python3 package_release.py`，在 `dist/` 目录生成正式版 ZIP 和 SHA-256 校验文件。构建使用固定公钥保持扩展 ID 稳定，只包含明确列出的文件。请勿将整个工作目录、浏览器用户数据、会话文件或个人规则打包发布。

## 测试

在仓库根目录运行 `node tests/routes.mjs`，进入 `companion/` 运行 `go test ./...`。

如需运行可选的浏览器集成测试，请安装 Node 版 Playwright，构建 `dist/tabloom`，确保端口 17863 空闲，然后运行 `node tests/fixture.cjs <Chrome-for-Testing-executable>`。测试使用临时浏览器配置和模拟站点。
