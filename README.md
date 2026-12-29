# 国内直飞机票监控

每天看一次未来 30 天的直飞低价。按出发日期对比全天最低价和 **09:00–18:00 起飞**的最低价，避免只看到清晨的便宜航班。支持 Telegram 汇总、价格日历和涨跌提醒，也可以只导出 CSV。

默认查询重庆江北出发，飞往合肥、南京和亳州。数据来自[同程旅行](https://www.ly.com/flights/)的公开机票页面，无需配置机票 API 密钥。页面结构可能变化，报价和行李额度以购票页面为准。

## 快速运行

准备 Node.js 24.5 或更高版本、npm 和 curl。Linux 生成图片需要中文字体，Debian / Ubuntu 可以安装 `fonts-noto-cjk`。无法绘图时自动改用文字日历。

```bash
git clone https://github.com/LeonardQuan/flight-price-monitor.git
cd flight-price-monitor
npm ci
npm test
node flight.cjs
```

最后一条命令实际查询并在当前项目目录生成带时间戳的 CSV。默认三条航线共请求 90 个页面，通常需要几分钟。请低频使用并遵守数据源使用规则。遇到限流时暂停查询。

## 修改航线

编辑 [routes.json](routes.json)，使用机场三字码。比如只查上海虹桥飞北京首都，可写成下面这样。

```json
{
  "origin": "SHA",
  "originName": "上海",
  "cities": { "PEK": "北京" }
}
```

支持 1–5 个目的地。只有页面返回的起降机场、出发日期和查询条件一致时才采用报价。默认三条航线已做过实际查询，其他机场需自行验证页面是否支持。

## Telegram 推送（可选）

用 [@BotFather](https://t.me/BotFather) 的 `/newbot` 创建专用机器人。不要把令牌发到聊天、Issue 或仓库里。以下方式任选一种。

- **Windows** 双击 `配对机器人.cmd`，输入令牌，打开终端给出的链接并点击「开始」。
- **Linux Bash** 在项目目录执行以下命令，按提示打开链接。配对会调用 getUpdates，使用了 webhook 的机器人请改用手动配置。
- **手动配置** 将 `.env.example` 复制为 `.env`，填写 `TELEGRAM_BOT_TOKEN` 和数字 `TELEGRAM_CHAT_ID`。先在 Telegram 里给自己的机器人发一次 `/start`。

```bash
read -rsp 'Bot token: ' token && echo
TELEGRAM_BOT_TOKEN="$token" node flight.cjs --pair
unset token
```

自动配对会创建 `.env`，已有文件不会被覆盖。Linux 建议执行 `chmod 600 .env`。运行环境须能访问 Telegram API，可在进程环境中设置 `HTTPS_PROXY`。

```bash
node flight.cjs --test       # 只发送一条测试消息
node flight.cjs --telegram   # 查询、导出 CSV 并按规则推送
```

每天首次启用推送的查询会汇总最低价日期，按起飞时间分组，随后逐张发送各航线日历。当天再次运行仅发送符合规则的提醒。日历颜色按每列独立计算，绿色表示本列最低价，黄色贵 1–100 元，红色贵 100 元以上。灰色格会区分无报价和查询异常。

## Linux 定时运行

脚本每次运行一轮后退出。若服务器时区是北京时间，且项目在 `/opt/flight-price-monitor`，可用 `crontab -e` 添加下行。用 `command -v node` 确认实际路径，运行用户需能写入项目目录。

```cron
0 8,13,20 * * * cd /opt/flight-price-monitor && /usr/bin/flock -n .run.lock /usr/bin/node flight.cjs --telegram >> monitor.log 2>&1
```

UTC 服务器将小时改为 `0,5,12`。脚本按北京时间划分日期。保留 `.flight-state.json` 以便跨轮比较，定期清理过期 CSV 和日志。首次运行建立基线，不回填之前的 CSV。

## 筛选与提醒规则

- 仅统计零经停的直飞经济舱，排除新海航、西部航空及明确标注无免费托运的报价。**无法保证其余票价含免费托运**。同价取最早起飞，09:00 和 18:00 均计入白天时段。
- 按同一航线、同一出发日的全天最低价比较。连续两次上涨累计至少 30 元、单次上涨至少 50 元，或上涨后比历史最低价高至少 20% 且差额至少 80 元时提醒。跌破历史最低价也会提醒。同一天同一航线、出发日和级别最多提醒一次。
- 没有报价可能是当天航班已结束或平台未展示库存。查询失败不按零元计价，也不代表停飞。
