# DEXHAND · 16 自由度绳驱灵巧手网页控制台

在线访问（GitHub Pages HTTPS）：**https://nemo-user525.github.io/dexhand-console/**

电脑浏览器（Chrome / Edge · Web Serial） → USB Type-C 数据线 → STM32F407 原生 USB Device CDC → 16 通道绳驱舵机驱动。

已完整实现 16 通道绳驱灵巧手网页控制台（拇指掌根旋转 `turn` + 五指上双节联动弯曲 `curl` / 掌根前后弯曲 `curl2` / 掌根左右摆动 `move`）、DEXHAND v1 协议核心、一键「开始 / 暂停」控制与快捷手势任务。

## 启动网页

Windows 双击 `start-web.cmd`，或在本目录执行：

```powershell
node server.mjs
```

在桌面 Chrome / Edge 打开 **http://localhost:4173**。也可以运行 `python -m http.server 4173 --bind 127.0.0.1 --directory dist`。网页无需 npm 安装，Three.js 和字体均在本地。不要直接双击 `index.html`，ES 模块需要通过 HTTP 提供。

本机开发环境已迁至 D 盘：Node.js 位于 `D:\DevTools\Codex\codex-runtimes\codex-primary-runtime\dependencies\node\bin`，GCC 位于 `D:\DevTools\mingw64\bin`。启动脚本自动加载 `scripts/dev-env.ps1`，优先使用这些工具，npm 缓存放在项目内的 `.cache/`，临时文件放在 `D:\DevTools\Temp\dexhand`（GCC 需要英文临时目录）。在新的 PowerShell 窗口开发时，先运行 `. .\scripts\dev-env.ps1`；完整测试可直接运行 `powershell -ExecutionPolicy Bypass -File .\scripts\test.ps1`。

## 已有功能

- 可旋转、缩放的通用机械右手；点击选中手指，上下拖动关节改变目标位置。该模型为运动学示意，未绑定实际 CAD、尺寸或角度。
- 0–100 滑条、数字输入；0 为伸直，100 为弯曲。六个初始通道为示例，可配置 1–24 个通道。
- 张开、握拳、胜利、OK、指向、点赞六种示意手势；快捷键 1–6。真实手能否实现这些动作取决于机构与行程。
- 保存当前姿态；动作关键帧、过渡时长、循环播放、JSON 导入导出。
- 舵机 ID、关联手指/关节、反向、校准行程、接口备注；配置保存至浏览器 localStorage，可导入导出。
- Web Serial 真实串口连接、DEXHAND 协议握手、显式启用输出、通信日志。没有握手成功不发送运动命令。
- Esc 或「停止所有动作」停止播放并发送停止命令；标签页隐藏时自动停止真实输出。设备状态与界面目标分开显示，未收到测量值显示 `设备 —`。

## USB 开源方案与接入

USB 设备栈采用 [TinyUSB](https://github.com/hathach/tinyusb) 的 CDC 路线，已保留 **0.19.0** 官方示例与 MIT 许可证。网页串口 API 参考 [Chrome 官方 Web Serial 文档](https://developer.chrome.com/docs/capabilities/serial) 和 [GoogleChromeLabs/serial-terminal](https://github.com/GoogleChromeLabs/serial-terminal)（仅作参考，未复制终端 UI）。手势/示教交互参考 [LinkerHand 官方网页示教器](https://github.com/linker-bot/linkerhand-cpp-sdk)，项目未复制其 SDK，也不声称兼容其 CAN/Modbus 协议。

`firmware/usb_device/` 包含：

| 文件 | 用途 |
| --- | --- |
| `dexhand_device.c/.h` | 有界 JSON 行协议、握手、输出门控、位置检查、看门狗、测量回报 |
| `tinyusb_port.c/.h` | TinyUSB CDC 接收、DTR/连接状态、非阻塞 TX 队列、协议层接入 |
| `port_example.c` | 其他 USB CDC 栈的回调接入示例，板级函数待实现 |
| `vendor/jsmn.h` | MIT 开源 JSON tokenizer，项目另做语法和类型检查 |

确定板子后，从 TinyUSB 官方对应板子的 device CDC 示例起步。执行 `scripts/fetch-tinyusb.ps1` 可获取完整的固定版本；本工程只保存所需的上游示例快照，未假定具体 MCU。

TinyUSB 接入顺序：

1. 在主控工程正常初始化板级时钟、USB 引脚、USB Device 栈和 CDC 描述符。
2. 加入 `dexhand_device.c` 和 `tinyusb_port.c`。调用 `dexhand_tinyusb_init(实际通道数, &callbacks)`；`callbacks.tx` 由适配层替换，`user` 保留给板级回调。
3. 实现 `move`、`enable`、`stop` 三个回调。`move` 必须先校验全部舵机 ID/机构限位，再一次性接受运动；不得部分执行后返回失败。`enable(true)` 只启用驱动，不得恢复旧目标。所有回调必须非阻塞。
4. 在同一任务中持续服务 `tud_task()` 与 `dexhand_tinyusb_task(now_ms)`，后者至少每 10–20 ms 执行。已有 RTOS USB 任务时，按所用平台的 TinyUSB 线程模型整合。
5. USB reset / unmount / suspend / DTR 关闭时从前台任务调用 `dexhand_tinyusb_disconnected()`。适配层任务也会检测连接状态。USB 中断只入队，不在 ISR 中运行 JSON/舵机逻辑。
6. 有实际位置传感器时调用 `dexhand_tinyusb_feedback()`。无反馈的 PWM 舵机不伪造实际位置。

协议核心使用静态 RX 缓冲和有界栈上 token 数组；为前台任务预留至少 6 KB 栈并在目标芯片测量。TinyUSB TX 队列另外占 2 KB。其他 CDC 栈可照 `port_example.c` 接入：USB 收到的任意分包拼入 `dh_feed`，空闲时调用 `dh_tick`，断开调用 `dh_disconnect`。TX 回调必须复制内容；USB 发送忙时应排队，不能引用协议函数的临时栈缓冲。

Type-C 是连接器。原生 CDC 需要实际接到有 USB Device 能力的芯片接口；如果板上是 USB 转串口芯片，也可沿用网页协议，但主控端改为 UART 接收。供电、CC、电平、共地和实际 USB 走线必须根据原理图确认。固件停止行为应由机构决定；网页停止不等同于实体急停或独立 MCU 看门狗。

## DEXHAND v1 协议

UTF-8 JSON，每行一包、LF 结尾。CDC 的 USB 64 字节分包不等于应用层完整数据包。单行限制 1535 字节，数值字段仅允许非负整数，`seq` 为 1–2147483647。波特率请求为 115200，原生 CDC 不必用它决定 USB 传输速率。

```json
{"type":"hello","protocol":"dexhand","version":1,"seq":1}
{"type":"hello","seq":1,"protocol":"dexhand","version":1,"device":"DEXHAND CDC","channels":6}
{"type":"arm","enabled":true,"seq":2}
{"type":"armed","seq":2,"enabled":true}
{"type":"pose","values":[[1,500],[2,200]],"duration":800,"seq":3}
{"type":"ack","seq":3}
{"type":"ping","seq":4}
{"type":"pong","seq":4}
{"type":"state","armed":true,"values":[[1,490],[2,195]]}
{"type":"stop","seq":5}
{"type":"stopped","seq":5}
```

- `values` 为 `[舵机 ID, 归一化位置]` 数组，ID 0–253，位置 0–1000。ID 是逻辑编号，不能直接当 GPIO。网页根据最小/最大行程与反向把 0–100 映射到该值；板级驱动再将值换算为 PWM、UART、CAN 等。
- `duration` 为 80–30000 ms 的目标过渡时间。板级驱动负责非阻塞运动规划。网页手动操作采用选择的时长；demo 按约 80 ms 周期发送插值位置。
- `ack` 只表示主控接受了命令，不代表已到位；`state` 仅发布真实测量。
- 网页每 300 ms 发送心跳。固件超过 1200 ms 未收到有效保持连接命令时关闭输出，回报 `stopped`，`reason:watchdog`。主控前台任务必须持续调用 `dh_tick`。
- 未握手、未启用、越界、重复 ID、错误 JSON 和驱动拒绝会返回 `error`；驱动拒绝位置命令会立即停止并关闭输出。
- 重新握手和 USB 断开均清除输出启用状态；重新连接后须重新启用。

## 验证

```powershell
node --test tests/*.test.mjs
gcc -std=c99 -Wall -Wextra -Werror -pedantic -Ifirmware/usb_device tests/device_test.c firmware/usb_device/dexhand_device.c -o tests/device_test.exe
.\tests\device_test.exe
```

自动检查覆盖映射、反向、序列校验、CDC 分包、握手、输出启用、非法数据、停止、时钟回绕及看门狗；Web Serial 使用模拟设备。浏览器验证覆盖手势、滑条、映射错误拦截、动作编排与响应式布局。芯片 USB 枚举、电气连接、舵机真实行程尚未测试。

## 后续需要的硬件信息

主控型号与开发板/原理图；Type-C 的接法；舵机型号与 PWM/UART/CAN 接口；每个舵机 ID/接线/所属关节；允许位置范围和正反方向。提供后可完成板级 USB 初始化、具体舵机驱动和实物标定。

第三方组件：Three.js 0.180.0（MIT）、Space Grotesk（SIL OFL）、jsmn（MIT）、TinyUSB 示例 0.19.0（MIT）。许可证均随文件保留。
