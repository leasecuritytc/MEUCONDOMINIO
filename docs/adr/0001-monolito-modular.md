# ADR-0001: Monólito modular

**Status:** aceito · 2026-11-28

**Contexto:** produto novo, time pequeno, domínio com muitos módulos acoplados (cadastro alimenta financeiro, ocorrências viram ordens de serviço).

**Decisão:** uma API NestJS com módulos isolados por contexto (M01…M15), comunicação entre módulos por eventos internos (outbox) e um worker separado para filas. Integrações IoT (Hikvision/Tuya) ficarão em um serviço próprio na Fase 2.

**Consequências:** deploy e depuração simples; fronteiras mantidas por convenção e revisão. Extrair um módulo para serviço próprio só quando houver necessidade medida de escala.
