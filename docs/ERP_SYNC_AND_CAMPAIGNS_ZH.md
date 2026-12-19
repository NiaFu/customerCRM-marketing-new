# ERP 自动同步、订单消费分组与短信／邮件（第二阶段）

本功能位于 [customerCRM-marketing-new](https://github.com/NiaFu/customerCRM-marketing-new)。

## 已实现的业务规则

1. **登录后自动同步**：登录成功后前端读取 `GET /api/erp/status`。如果 ERP 授权 API 已配置并启用，自动调用 `POST /api/erp/sync`，再刷新客户列表。ERP 未接通时登录不会被阻断。
2. **手动同步按钮**：Dashboard、Customers 页面显示 Sync，只有授权连接配置完整时才能执行。
3. **只同步本人管理的客户**：设置 `ERP_OWNER_SALES_ID`，向 ERP 发送负责人筛选参数，同时对每一条返回数据再次核对 `ownerSalesId` 或 `owners[].id`。不匹配的记录不入库。**这只是技术过滤，不能代替 ERP 官方的授权与服务端权限控制**。
4. **按 ERP Customer ID 去重**：用 `erp_customer_id` 做 UPSERT；手机号与已有本地记录冲突时跳过，不擅自合并，提示 skipped 需要后续人工核对。
5. **订单与消费分类**：以 ERP `orderCount` 判断有无订单，使用 `totalSpendCents` 转成 AUD 累计消费金额，分为：
   - 无订单：`orderCount = 0`
   - 已下单，低于 $3,000：`0 <= totalSpendCents < 300000`
   - 已下单，$3,000–$5,999.99：`300000 <= totalSpendCents < 600000`
   - 已下单，$6,000–$8,999.99：`600000 <= totalSpendCents < 900000`
   - 已下单，$9,000 及以上：`totalSpendCents >= 900000`
   - “Has orders”显示所有 `orderCount > 0` 的客户。
6. **单发 SMS**：保留原有客户详情短信功能，默认 PREVIEW；ClickSend 正式发送需要单独配置。
7. **群发 SMS**：新增 SMS & email 工作台、订单消费筛选及显式收件人选择。每批最多 25 人。服务端验证**每一位**收件人具备记录在案的 SMS 营销许可、没有退订，才会保存预览。重复 batchId + customerId 不会重复提交。同意状态不完整将阻止整批执行。即使配置 ClickSend，真实群发也要单独设置 `BULK_SMS_ENABLED=true`。
8. **单发邮件**：客户详情的 Single email 使用本地邮件应用打开 `mailto:` 草稿，不由 CRM 直接发出。
9. **群发邮件**：工作台仅允许选择明确具有**邮件营销许可**、邮箱非空、未退订且没有 doNotEmail 标志的客户，最多 20 人，打开邮件软件 BCC 草稿；**不会由 CRM 后端自动发送邮件**。由操作员最终审查并点击发送。

## 接通 ERP 的前提

目前用户提供了真实 ERP 的 `customers[]` 和 `meta` **响应结构**，但没有提供正式的 **Request URL、认证方式及查询参数**。因此真实 ERP API 的接入**尚未完成验证**。为了避免绕过公司权限，不使用员工密码、浏览器会话 Cookie 或抓包得到的个人 Token。请由 ERP 管理员提供官方批准的只读 API 凭证和客户列表 URL。

默认设置：

```dotenv
ERP_SYNC_ENABLED=false
ERP_SYNC_NOTES=false
ERP_CUSTOMERS_URL=
ERP_OWNER_SALES_ID=
ERP_ACCESS_TOKEN=
BULK_SMS_ENABLED=false
SMS_MODE=preview
```

`ERP_CUSTOMERS_URL` 必须指向 HTTPS 的 `erp.irelax.com`；适配器尝试传入 `page`、`pageSize` 和 `ownerSalesId`，这些参数需要与 ERP 官方接口核对。连接使用服务端 Bearer Token，不会将其返回浏览器。只读获取客户，不向 ERP 写数据。

同步字段（最小必要范围）：`id`、`ownerSalesId`、`name`、`phone`、`email`、`heardAboutUs`、`storeName`、`orderCount`、`totalSpendCents`、`nextFollowUpAt`、`budgetRange`、`updatedAt`、`doNotEmail`。默认**不**复制 `ethnicity`、`coreNeeds`、健康数据和长篇 `notes`。设置 `ERP_SYNC_NOTES=true` 才会同步备注，该选择必须经过公司隐私许可。

ERP 示例中的 `Marketing: Yes`、`doNotEmail: false`、购买行为、到店记录等，**不会自动设置** SMS 或 Email Marketing Consent。两种营销同意需分别明确记录来源。

## 接入说明

1. 取得公司对客户资料外部存储/处理和商业通讯的批准；ERP 管理员提供只读 API URL、独立 API token、本人员工 owner ID。
2. 在 **本地** `.env.supabase` 填写前述字段，将 `ERP_SYNC_ENABLED` 切换为 `true`。不要提交密码或 Token 至 GitHub。
3. 运行 `docker compose --env-file .env.supabase -f docker-compose.supabase.yml up --build`，Flyway 自动执行 `V4__erp_sync_and_segments.sql`。
4. 登录 CRM 将自动尝试第一次同步，也可使用 Sync 按钮。核查 `/api/erp/status`、`crm_app.customers` 和 `crm_app.erp_sync_runs`。
5. 用**虚构数据或公司明确批准的测试记录**核对总数、订单分层、重复手机号冲突以及负责人过滤。
6. 发送前人工确认每位客户的有效营销许可，并落实公司批准的退订/发件人身份处理流程。

## 当前限制与安全边界

- **没有 ERP 真实 URL/官方授权 Token，不能实时同步实际数据**；前端会显示“Not connected”。
- 手机号冲突的记录目前跳过；客户从本人名下转出后，**历史同步记录不会自动撤销/清理**。正式使用前需要完成访问收回、数据保留和删除策略。
- 订单金额只来自 ERP `totalSpendCents`，不等于报价、未付款订单或本地 Won Deal 金额。
- 邮件使用本地邮件应用草稿，CRM 不负责可靠送达、退订链接或邮件发送日志；正式营销群发需要合规服务商与可用的退订机制。
- ClickSend QUEUED 不代表送达。正式群发短信需优先上线双向 STOP、送达回执、可靠发件人身份和拒发清单。
- 多租户、团队权限、HTTPS、正式备份、生产级审计尚未完备。**目前只在本地和授权测试环境使用虚构资料**。
