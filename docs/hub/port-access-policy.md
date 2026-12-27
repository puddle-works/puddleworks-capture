# Reservoir hub port access policy

**Design for review, not a live policy.** Nothing here is installed on a Box,
and no login or token named here exists yet. The grants below are proposed and
untested; they must pass the checks under "Evidence before any live use" on
disposable data before review approves them for a deploy.

## In short

- **Why it exists:** a thread on the `capture` Box runs with sudo, and Box apps
  can reach each other's ports. The owner accepted that risk only with controls
  (Y488 (a), [ADR-0041](../adr/0041-reservoir-is-a-second-box-app.md)). One of
  them is that the hub's port is protected by its own access policy, not by the
  separation between Box apps.
- **What it says:** the hub answers only signed-in calls, each login may run
  only the workflows its job needs, nobody but the owner may run the behaviors
  directly, and nothing on the Reservoir app listens without sign-in.
- **What the owner approves:** the logins and tokens themselves, and the policy
  as part of a reviewed release. Each is a separate approval relayed by the
  portfolio manager.

## Words used here

- **Port:** the network address the hub's swamp serve listens on. On a Box it is
  the one the Box gives the app.
- **Login (principal):** who the hub sees for a call, such as `user:amp`.
- **Token:** the secret a login signs in with.
- **Grants:** the hub's access rules: which login may run which workflow or read
  which data.
- **Admin:** a login named in `swamp serve --admins`, which may do anything.

## Four layers

1. **One listener.** The Reservoir app runs one process that listens: swamp
   serve on the Box-provided port. It starts no other server, so Capture's
   read-only page (`@puddleworks/capture/web` `serve`, on 127.0.0.1) and the
   Slack app's `serve` don't run on the Box. Any app or thread on the Box could
   reach a listener that has no sign-in.
2. **Sign-in on every call.** Serve runs with token sign-in
   (`--auth-mode token`). A call with no token, an unknown token or an expired
   one is refused before any grant is read. The Box address stays public, as
   ADR-0040 chose, so sign-in is the only gate in front of the grants.
3. **Least grants.** Each login gets only the workflows and data in the table
   below. Anything not granted is refused.
4. **Only the owner is admin.** `--admins` names the owner's login alone. No
   other login gets `run` on a behavior (`model:capture`, `model:capture-hub` or
   the queue's behavior), because with it a caller could run any method directly
   and name someone else as the actor.

## Who may do what

The logins are the placeholders the grant examples use. Change them to the real
ones when the owner approves them.

| Login           | Who uses it                              | May run                                                                        | May read                          |
| --------------- | ---------------------------------------- | ------------------------------------------------------------------------------ | --------------------------------- |
| owner (admin)   | The owner                                | Everything                                                                     | Everything                        |
| `user:amp`      | Every Amp thread (ADR-0040)              | `capture-app-step`, `capture-hub-list`, queue claim, heartbeat, close and list | `data:capture`, cache, queue      |
| `user:herdr`    | Herdr on the Mac                         | `capture-app-step`, queue claim, heartbeat, close and list                     | `data:capture`, queue             |
| `user:mac-desk` | The Mac's request sender                 | `capture-hub-receive`                                                          | cache                             |
| `user:studio`   | Another machine's sender                 | `capture-hub-receive`                                                          | cache                             |
| `user:capture`  | The queue opener (loop-exchange)         | queue open, close and list                                                     | queue                             |
| A person        | Someone using the Capture app on the hub | `capture-app-step`                                                             | `data:capture` and the app itself |

Capture still decides which steps a login's person may take. `user:amp` is a
builder, so it can start building and record results but can't agree a request
(ADR-0040). If each Amp thread gets its own login for queue claims (the thread
isolation design), those logins replace `user:amp` in the queue rows only.

The owner chose a separate login for Herdr (Y631 (a)), so a sender token cannot
also take Herdr's Capture steps or queue jobs. Herdr needs its own builder
person in Capture's people list, mapped to its login, before it takes a step.
Adding that person to the live hub's Capture data needs the owner's separate
approval. The `capture-app-step` grant lets Herdr request any app step;
Capture's person and request roles decide which steps it may actually take. The
`data:capture` grant lets it read that behavior's data, not only its own
requests. Neither login may receive broader grants through a group or resource
pattern, or the separation would not hold. The sender's `data:capture-hub` read
grant also permits reading the cache data, not just the result of its own send.

## The grants

This adapts the cache example (`docs/hub/grants-hub.yaml`) and
[agent-exchange's queue example](https://github.com/puddle-works/agent-exchange/blob/0bb6072bef55b66296a8b7424b3f5894ca9620b5/docs/hub/grants-queue.yaml#L25-L45)
with the Capture app's own grants, in the same file format. The linked example
names `user:mac-desk` as the worker: do not install it unchanged alongside this
policy, or it would give the sender queue access again. The resource names are
the ones those examples and the README use. Confirm each against the pinned
Swamp version before review.

```yaml
grants:
  # Amp threads: Capture steps, the combined list and the queue.
  - subject: user:amp
    effect: allow
    actions: [run]
    resource: workflow:@puddleworks/capture-app-step
  - subject: user:amp
    effect: allow
    actions: [read]
    resource: data:capture
  - subject: user:amp
    effect: allow
    actions: [run]
    resource: workflow:@puddleworks/capture-hub-list
  - subject: user:amp
    effect: allow
    actions: [read]
    resource: data:capture-hub
  - subject: user:amp
    effect: allow
    actions: [run]
    resource: workflow:@puddleworks/agent-exchange-queue-claim
  - subject: user:amp
    effect: allow
    actions: [run]
    resource: workflow:@puddleworks/agent-exchange-queue-heartbeat
  - subject: user:amp
    effect: allow
    actions: [run]
    resource: workflow:@puddleworks/agent-exchange-queue-close
  - subject: user:amp
    effect: allow
    actions: [run]
    resource: workflow:@puddleworks/agent-exchange-queue-list
  - subject: user:amp
    effect: allow
    actions: [read]
    resource: data:agent-exchange-queue
  # The Mac's sender, separate from Herdr.
  - subject: user:mac-desk
    effect: allow
    actions: [run]
    resource: workflow:@puddleworks/capture-hub-receive
  - subject: user:mac-desk
    effect: allow
    actions: [read]
    resource: data:capture-hub
  # Herdr: Capture steps and the work queue, but not the sender.
  - subject: user:herdr
    effect: allow
    actions: [run]
    resource: workflow:@puddleworks/capture-app-step
  - subject: user:herdr
    effect: allow
    actions: [read]
    resource: data:capture
  - subject: user:herdr
    effect: allow
    actions: [run]
    resource: workflow:@puddleworks/agent-exchange-queue-claim
  - subject: user:herdr
    effect: allow
    actions: [run]
    resource: workflow:@puddleworks/agent-exchange-queue-heartbeat
  - subject: user:herdr
    effect: allow
    actions: [run]
    resource: workflow:@puddleworks/agent-exchange-queue-close
  - subject: user:herdr
    effect: allow
    actions: [run]
    resource: workflow:@puddleworks/agent-exchange-queue-list
  - subject: user:herdr
    effect: allow
    actions: [read]
    resource: data:agent-exchange-queue
  # Another machine's sender.
  - subject: user:studio
    effect: allow
    actions: [run]
    resource: workflow:@puddleworks/capture-hub-receive
  - subject: user:studio
    effect: allow
    actions: [read]
    resource: data:capture-hub
  # The queue opener.
  - subject: user:capture
    effect: allow
    actions: [run]
    resource: workflow:@puddleworks/agent-exchange-queue-open
  - subject: user:capture
    effect: allow
    actions: [run]
    resource: workflow:@puddleworks/agent-exchange-queue-close
  - subject: user:capture
    effect: allow
    actions: [run]
    resource: workflow:@puddleworks/agent-exchange-queue-list
  - subject: user:capture
    effect: allow
    actions: [read]
    resource: data:agent-exchange-queue
  # People using the Capture app: one group, added person by person.
  - subject: group:capture-people
    effect: allow
    actions: [read]
    resource: access:swamp/apps/@puddleworks/capture
  - subject: group:capture-people
    effect: allow
    actions: [read]
    resource: data:capture
  - subject: group:capture-people
    effect: allow
    actions: [run]
    resource: workflow:@puddleworks/capture-app-step
```

## Tokens

Each login's token is minted only with the owner's approval, for the shortest
duration that works, and stored only where its user needs it, never in git, a
log or a thread. A token that may have leaked is revoked at once and the hub
checked to refuse it. Machine tokens are not shared between machines.

## Evidence before any live use

With disposable data, the pinned combined release and made-up logins, set up the
same grant rules and group memberships planned for the live hub, mapped to those
logins:

1. A call with no token, a wrong token and an expired token is refused.
2. Each login can do what its row allows, including Herdr taking a permitted
   Capture step and claiming, heartbeating, listing and closing a job. The Mac
   sender is refused `capture-app-step`, `data:capture`, every queue workflow
   and queue data. Herdr is refused `capture-hub-receive`, `capture-hub-list`,
   cache data and queue open. Also check `user:studio` is refused a queue claim,
   `user:amp` is refused `capture-hub-receive`, and `user:capture` is refused a
   claim.
3. No login but the admin can run a method on `model:capture`,
   `model:capture-hub` or the queue's behavior directly.
4. `user:amp` and `user:herdr` can each start building but are refused when they
   try to agree a request. Use separate agreed requests for building and
   separate requests ready for agreement, all owned by another person. After
   each refused agreement, confirm that the owner can agree that same version.
5. From another app on the same Box, or a process on the Box that isn't signed
   in, the hub refuses every call, and no other port on the Reservoir app
   answers.
6. Inspect the planned live grants and group memberships to confirm neither
   sender nor Herdr gets broader rights through a group or resource pattern. If
   either changes, repeat the checks with the revised setup before use.

Record each result. A missing or failed check blocks the policy from review.

## Not covered

Creating or storing any login or token, adding Herdr's builder person to the
live hub's Capture data, deploying the policy, making the app private, and
per-thread logins for Amp threads. Each needs the owner's own approval.
