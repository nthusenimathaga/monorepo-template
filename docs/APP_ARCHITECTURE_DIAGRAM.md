# App Architecture Diagram

---

## Simplified View

A bird's-eye overview of the system's major layers.

```mermaid
flowchart LR
    clients[Client Apps<br/>Web · Mobile]
    api[API Service]

    subgraph workers[Background Workers]
        bullmq[BullMQ Workers<br/>provision · migrate · email · sms]
        workflow[Workflow Worker]
    end

    db[(Databases<br/>Control + Tenant)]
    queues[(Queues<br/>Redis · SQS)]

    subgraph externals[External Services]
        comms[Comms<br/>Resend · BulkSMS]
        infra[Infra<br/>Neon API · AI provider]
        obs[Observability<br/>Honeycomb · Sentry · Loki]
    end

    clients -->|REST| api
    api --> db
    api --> queues
    queues --> bullmq
    queues --> workflow
    bullmq --> db
    bullmq --> comms
    bullmq --> infra
    workflow --> db
    workflow --> queues
    workflow --> infra
    api -.-> obs
    workflow -.-> obs
```

---

## Complete View

All services, workers, queues, and data flows.

```mermaid
flowchart LR
    subgraph clients[Client Apps]
        web[Web app]
        mobile[Mobile app]
    end

    api[API service<br/>auth, tenants, workflows, secrets]

    subgraph workers[Background Workers]
        provision[Tenant provision worker]
        migrate[Schema migrate worker]
        email[Email worker]
        sms[SMS worker]
        workflow[Workflow execution worker]
    end

    control[(Control DB)]
    tenant[(Tenant DBs)]
    redis[(Redis / BullMQ)]
    sqs[(SQS)]

    subgraph externals[External Services]
        neon[Neon API]
        resend[Resend]
        bulksms[BulkSMS]
        ai[AI provider]
        observability[Observability<br/>Honeycomb, Sentry, Loki]
    end

    web -->|REST API| api
    mobile -->|REST API| api

    api -->|users, sessions, tenants,<br/>memberships, tenant metadata| control
    api -->|tenant workflows, runs,<br/>logs, secrets| tenant

    api -->|enqueue provision, migrate,<br/>email, SMS jobs| redis
    api -->|publish workflow step messages| sqs

    redis --> provision
    redis --> migrate
    redis --> email
    redis --> sms
    sqs --> workflow

    provision -->|create tenant project| neon
    provision -->|store conn info, status, events| control
    provision -->|migrate new tenant DB| tenant

    migrate -->|read tenant registry| control
    migrate -->|apply schema updates| tenant

    email --> resend
    sms --> bulksms

    workflow -->|load tenant connection metadata| control
    workflow -->|read and update runs,<br/>step runs, logs| tenant
    workflow -->|enqueue next steps and retries| sqs
    workflow --> ai

    api -.-> observability
    workflow -.-> observability
```

---

## Notes

- Web and mobile are thin clients over the API.
- The control DB stores platform-level data: users, sessions, tenants, memberships, and tenant connection metadata.
- Each tenant gets its own isolated Neon Postgres database for application data and workflow execution state.
- Redis/BullMQ workers (provision, migrate, email, sms) run in-process with the API app.
- The workflow worker is a separate app that long-polls SQS FIFO to execute DAG steps (trigger, delay, condition, ai_agent).