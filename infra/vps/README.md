# MEU CONDOMINIO no VPS (demonstração para vendas)

Coloca a plataforma no ar em **https://meucondominio.security3c.com.br**, no mesmo VPS que já atende outros sites, sem mexer neles.

- **Modo:** demonstração. Sobe com o Residencial Jardim das Flores preenchido; Asaas, NFS-e e canais de aviso ficam **simulados**. Na entrada do 1º cliente, passa para produção.
- **Segredos:** todos gerados no próprio servidor (`infra/vps/.env`, só leitura do root). Nenhuma senha de desenvolvimento é usada.
- **Login:** só na plataforma (Keycloak em `/auth`). O console de administração do Keycloak **não** fica exposto na internet.
- **Seu acesso:** o superadmin vira o seu e-mail, com senha temporária, troca obrigatória no 1º acesso e aplicativo autenticador.

## O que precisa no VPS

Linux com Docker e Docker Compose v2, 4 GB de RAM livres e 15 GB de disco. Sem Docker: `curl -fsSL https://get.docker.com | sh`.

## Passo a passo

1. **DNS:** no painel do domínio security3c.com.br, crie um registro **A** com nome `meucondominio` apontando para o IP do VPS.
2. **Instalar** (no VPS):

   ```bash
   git clone https://github.com/leasecuritytc/meucondominio.git /opt/meucondominio
   cd /opt/meucondominio
   sudo bash infra/vps/instalar.sh
   ```

   O script pergunta o domínio e o seu e-mail, gera os segredos, constrói o sistema (5 a 10 minutos na 1ª vez) e mostra onde estão as senhas.
3. **Ligar ao servidor web** (só se o script disser "Modo: proxy"; veja abaixo).
4. **Senhas:** `sudo cat /opt/meucondominio/infra/vps/gerado/credenciais.txt`. Guarde num gerenciador de senhas e apague o arquivo.
5. **Backup diário:** `echo "0 3 * * * root bash /opt/meucondominio/infra/vps/backup.sh" | sudo tee /etc/cron.d/meucondominio-backup`

## Ligar ao servidor web

Se as portas 80/443 já estão em uso pelos seus sites, a plataforma escuta só em `127.0.0.1:3100` e o servidor web atual encaminha o domínio para lá, com HTTPS.

**Nginx** (crie `/etc/nginx/sites-available/meucondominio` e ative):

```nginx
server {
    listen 80;
    server_name meucondominio.security3c.com.br;

    client_max_body_size 210m;         # vídeos do condomínio (até 200 MB) e planilhas
    proxy_request_buffering off;       # o envio de vídeo vai direto para a plataforma, sem disco do Nginx
    proxy_buffer_size 128k;            # cabeçalhos grandes do login
    proxy_buffers 4 256k;

    location / {
        proxy_pass http://127.0.0.1:3100;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header X-Forwarded-Host $host;
    }
}
```

```bash
sudo ln -s /etc/nginx/sites-available/meucondominio /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d meucondominio.security3c.com.br   # emite o HTTPS e ajusta o bloco sozinho
```

**Caddy** (acrescente ao Caddyfile do servidor e recarregue):

```
meucondominio.security3c.com.br {
	reverse_proxy 127.0.0.1:3100
}
```

Se as portas 80/443 estão livres, o script usa o modo **direto** e emite o certificado sozinho.

## Dia a dia

```bash
cd /opt/meucondominio
C="docker compose --env-file infra/vps/.env -f infra/vps/docker-compose.yml"
$C ps                       # situação
$C logs -f api web          # registros
git pull && sudo bash infra/vps/instalar.sh   # atualizar para a versão mais nova (mantém dados e senhas)
```

### Instalação anterior à logo/nome novo (uma vez só)

O Keycloak guarda o tema e o nome do realm no banco; atualizar o código não os altera. Se o sistema já estava instalado antes da logo da SECURITY3C, rode uma vez:

```bash
cd /opt/meucondominio && set -a && . infra/vps/.env && set +a
docker compose --env-file infra/vps/.env -f infra/vps/docker-compose.yml exec -T keycloak bash -c "/opt/keycloak/bin/kcadm.sh config credentials --server http://localhost:8080/auth --realm master --user admin --password '$KC_BOOTSTRAP_ADMIN_PASS' && /opt/keycloak/bin/kcadm.sh update realms/s3c -s displayName=MEUCONDOMINIO -s loginTheme=s3c"
```

## E-mail (esqueci a senha e convites)

Sem SMTP o Keycloak não consegue enviar e "Esqueci minha senha" falha. Use uma caixa de envio da SECURITY3C (ou um serviço como Brevo, Mailgun ou Amazon SES) e rode no servidor:

```bash
cd /opt/meucondominio
SMTP_HOST=smtp.exemplo.com SMTP_PORT=587 SMTP_USER=usuario SMTP_PASS='senha' SMTP_FROM=nao-responda@security3c.com.br \
  bash infra/vps/smtp.sh seu-email@exemplo.com
```

Depois teste em "Esqueci minha senha". Se o e-mail cair em spam, configure SPF e DKIM do domínio no provedor de envio.

## Ainda fora deste pacote


- **Produção real:** chave do Asaas de cada condomínio, CNPJ real da SECURITY3C, provedores de WhatsApp/SMS/e-mail e NFS-e.

## Fotos e vídeos do condomínio

Ficam no volume `media` da API (`/data/media`), com limite de 10 MB por foto, 200 MB por vídeo e 2 GB por condomínio.
O `backup.sh` copia a pasta junto com o banco. Quem já tem o Nginx configurado precisa trocar `client_max_body_size 20m` por `210m`
(e acrescentar `proxy_request_buffering off;`) e rodar `sudo nginx -t && sudo systemctl reload nginx`.
