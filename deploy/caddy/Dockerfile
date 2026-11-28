# Caddy with the Cloudflare DNS provider (DNS-01 certificates for a VPN-only domain).
FROM caddy:2-builder AS builder
RUN xcaddy build --with github.com/caddy-dns/cloudflare

FROM caddy:2
COPY --from=builder /usr/bin/caddy /usr/bin/caddy
COPY initial.json /etc/caddy/initial.json
CMD ["caddy", "run", "--resume", "--config", "/etc/caddy/initial.json"]
