// Every target below comes from the box itself, not from memory:
// `tailscale serve status` (tailnet-only HTTPS ports),
// the compose port maps,
// lifekit-stack's Grafana provisioning (dashboard uids).
// When a surface moves, fix it here.
const HOST = 'https://dashboard-host.example.ts.net';

const CONTROL_UI = `${HOST}:18789`;
export const GRAFANA = `${HOST}:3000`;
const FINANCE_SENTRY = `${HOST}:4200`;
const LOGTO = `${HOST}:3002`;

export interface Link {
  label: string;
  href: string;
  note?: string;
}

export interface LinkGroup {
  title: string;
  links: Link[];
}

export const LINK_GROUPS: LinkGroup[] = [
  {
    // Deep-link paths are the running Control UI bundle's route table
    // (agents-home -> /agents, sessions, tasks, cron -> /automations). The
    // Control UI cannot be framed, so these only ever open in a new tab.
    title: 'OpenClaw Control UI',
    links: [
      {label: 'Control UI', href: CONTROL_UI},
      {label: 'Agents', href: `${CONTROL_UI}/agents`},
      {label: 'Sessions', href: `${CONTROL_UI}/sessions`},
      {label: 'Tasks', href: `${CONTROL_UI}/tasks`},
      {label: 'Automations', href: `${CONTROL_UI}/automations`, note: 'crons'},
    ],
  },
  {
    title: 'Apps',
    links: [
      {label: 'Basket', href: `${HOST}:3310`, note: 'tailnet only'},
      {label: 'Backstage', href: `${HOST}:18810`},
    ],
  },
  {
    title: 'Ops',
    links: [{label: 'DevClaw console', href: `${HOST}:18791/console`}],
  },
  {
    title: 'Identity',
    links: [{label: 'Logto sign-in admin console', href: `${LOGTO}/console`}],
  },
  {
    // Dashboards are provisioned from code: lifekit-box by lifekit-stack,
    // fs-* by finance-sentry. Login is manual (no anonymous access).
    title: 'Grafana',
    links: [
      {label: 'All dashboards', href: `${GRAFANA}/dashboards`},
      {label: 'Box at a glance', href: `${GRAFANA}/d/lifekit-box`},
      {label: 'Finance Sentry - health', href: `${GRAFANA}/d/fs-api-overview`},
    ],
  },
  {
    title: 'Finance Sentry',
    links: [
      {label: 'App', href: FINANCE_SENTRY},
      {label: 'Hangfire jobs', href: `${FINANCE_SENTRY}/hangfire`},
    ],
  },
];
