# ORACLE Plus 数据安全加固方案

> 记录日期：2026-10-06
> 状态：方案已定，待实施（用户后续处理）
> 适用：plus.oligocluster.com（端口 4000，代码库 /data/rna-analysis-plus/）
> classic（oracle.oligocluster.com）送审中，暂不动

---

## 一、现状（已查证）

### 已验证（有命令/源码证据）

| 层面 | 状态 |
|---|---|
| 公网入口 | 唯一入口 = cloudflared 隧道（HTTPS）；服务器无公网 IP（NAT 后，ens3 = 192.168.1.235） |
| 数据库 | PostgreSQL 监听 127.0.0.1:5432；pg_hba.conf = md5 |
| 后端端口 | node 监听 0.0.0.0:3000/4000，但 NAT 隔离，外部不可直达 |
| 防火墙 | iptables INPUT ACCEPT、ufw inactive（本地无防火墙，但 NAT 天然隔离） |
| API 鉴权 | **无任何 auth/token/key**；`list` 无 where 过滤、`delete` 无归属校验（源码证据） |
| 数据库密码 | 明文存 `.env`（`DATABASE_URL=postgres://postgres:***@localhost:5432/...`） |
| CORS | `CORS_ORIGIN=*` |
| Rate limit | ✅ 已有（express-rate-limit，`app.ts` 里 apiLimiter） |

### 结论

网络层 + 数据库层已保护；**API 层无鉴权是唯一的核心缺口**——任何能访问 plus.oligocluster.com 的人都能增删查数据。

### 未验证（需要进一步查）

1. **路由器端口转发**（192.168.1.1 是否把公网端口映射到 3000/4000）——需登录路由器查
2. **Cloudflare Access 策略**（dashboard 侧）——需 Cloudflare API token 或登录 dashboard 查

---

## 二、方案 A：共享访问令牌（推荐先做）

> 目标：挡住所有不知道 token 的匿名访问者。改动最小，几分钟可完成。

### 后端改动

**1. `.env` 加配置**（`/data/rna-analysis-plus/backend/.env`）：

```
ACCESS_TOKEN=<生成一个长随机串，例如 openssl rand -hex 32>
```

**2. `src/config/env.ts` 的 envSchema 加一行**：

```typescript
ACCESS_TOKEN: z.string().optional(),
```

**3. 新建 `src/middleware/auth.ts`**：

```typescript
import { Request, Response, NextFunction } from 'express'
import { env } from '../config/env'

export const authMiddleware = (req: Request, res: Response, next: NextFunction) => {
  const token = req.headers.authorization?.replace(/^Bearer\s+/i, '')
  if (env.ACCESS_TOKEN && token !== env.ACCESS_TOKEN) {
    res.status(401).json({ error: 'Unauthorized' })
    return
  }
  next()
}
```

**4. `src/app.ts` 在路由挂载前加中间件**（在 `app.use(env.API_PREFIX, systemRouter)` 之前）：

```typescript
import { authMiddleware } from './middleware/auth'
// ...
app.use(env.API_PREFIX, authMiddleware)
```

### 前端改动

前端 API 封装处统一加 header（具体文件需查 frontend 的 fetch/axios 封装，约在 `src/api/` 或 `src/services/`）：

```typescript
headers: { Authorization: `Bearer ${import.meta.env.VITE_ACCESS_TOKEN}` }
```

前端 `.env` 加：`VITE_ACCESS_TOKEN=<同上>`

### 部署

```bash
cd /data/rna-analysis-plus/backend
# 重新 build（如果有 TS 编译步骤，否则 dist 直接改）
npm run build   # 或 tsc

cd /data/rna-analysis-plus/frontend
npm run build

systemctl --user restart oracle-plus-backend
```

### 验证

```bash
# 无 token → 应返回 401
curl -s -o /dev/null -w "%{http_code}" -X POST http://localhost:4000/api/analysis/list
# 有 token → 应返回 200
curl -s -o /dev/null -w "%{http_code}" -X POST http://localhost:4000/api/analysis/list \
  -H "Authorization: Bearer <token>"
```

---

## 三、方案 B：Cloudflare Access（最强，需 dashboard 操作）

在 cloudflared 隧道前加登录（邮箱 OTP / Google 登录）。

- 位置：Cloudflare Zero Trust dashboard → Access → Applications → 添加 plus.oligocluster.com
- 效果：登录才进站，彻底挡住匿名
- 局限：配置在 dashboard 侧，服务器本地够不到，需用户登录 dashboard 或提供 API token

## 四、方案 C：完整登录 + 数据归属（彻底，工作量大）

- 数据库 analysis 表加 `owner` 字段
- 后端加登录（session/JWT）+ auth 中间件
- `list`/`detail` 按 owner 过滤；`delete` 加归属校验
- 前端加登录页
- 工作量：前端 + 后端大改，数小时到一天

---

## 五、附带加固（可选，低优先）

1. 数据库密码移出 `.env`（改 systemd 的 Environment 注入，或 secret manager）
2. `CORS_ORIGIN` 从 `*` 收紧到具体域名
3. 后端 `app.listen` 绑定 `127.0.0.1`（当前 NAT 已隔离，属 defense-in-depth）
4. pg_hba.conf 的 md5 升级为 scram-sha-256（PG 12 支持）

---

## 六、建议顺序

1. **方案 A**（共享 token）——先做，立即挡住匿名删除
2. **方案 B**（Cloudflare Access）——用户方便时在 dashboard 加
3. **方案 C**（数据归属）——有需要时再投入开发
