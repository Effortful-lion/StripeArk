# 密钥安全存放说明

本目录只存放**加密后的密文**，任何明文密钥、`.env`、账号密码、授权码都不得提交到本仓库。

## 加密方式

- 使用 [age](https://age-encryption.org/) 非对称加密（本机已安装 `age` / `sops`）。
- 公钥写在仓库根目录 `.sops.yaml`，可公开；**私钥在 `~/.config/sops/age/keys.txt`（600 权限），绝不入库、不上传、不进聊天**。
- 当前文件：`相关key准备.md.age`（对应本地 `docs/相关key准备.md` 的加密副本，含高德 Key、火山方舟 Key、QQ SMTP 授权码、JWT_SECRET 等）。

## 解密

```bash
age -d -i ~/.config/sops/age/keys.txt secrets/相关key准备.md.age
```

## 更新密文

```bash
age -r "$(age-keygen -y ~/.config/sops/age/keys.txt)" \
  -o secrets/相关key准备.md.age /path/to/相关key准备.md
```

## 结构化 env 文件（SOPS）

根目录 `.sops.yaml` 已配置 `secrets/*.yaml` 用同一 age 公钥加密，只加密值、保留键名可读：

```bash
sops edit secrets/backend.env.yaml      # 编辑并自动加密
sops -d secrets/backend.env.yaml        # 解密查看
```

## 线上/CI 使用

- 生产密钥直接 written 到服务器 `/etc/stripeark/backend.env`（640，不入库），通过 `--env-file` 注入。
- GitHub Actions 所需密钥（如 `VITE_AMAP_JS_KEY`、`DEPLOY_SSH_KEY`）配置在仓库 Settings → Secrets and variables → Actions，不通过本目录传递。

## 私钥丢失

密文将**无法恢复**。请离线备份 `~/.config/sops/age/keys.txt`（如加密U盘 / 密码管理器），不要放进本仓库。
