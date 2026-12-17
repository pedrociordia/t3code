# The office

The office gives threads a job. A lead hands work out, each department has a director, and directors run workers. Every seat has a Pokémon, its own instructions and the skills of its department.

Open it with the blue lens at the top of the sidebar, or **Open the office** in the command palette.

## Open a thread with a seat

Start a new thread and choose a seat under the composer:

- **Plain chat** stays outside the office.
- **Worker** does one job for a department. It needs a short task, and a client if there is one.
- **Department director** runs a department and its workers. Each department has one.
- **New department** creates it and starts its director.

The seat writes the thread's name and places it under whoever it answers to. Completing work never retires a director or the lead. Keep their seat, history and team for a handover. A deliberate departure requires an empty seat with no work or decisions pending.

## Finding a team

Every team starts folded, even when you reopen a worker chat. Click a director to open their chat, panel and team. Only that team expands. Workers stay together under their own department when their activity, project or status changes. Selecting another worker there keeps it open. Choosing the lead, another director or clicking outside closes it. Restoring an old link in the list does not change the stored conversation.

## Change a seat

Choose **Office seat…** in a thread's menu to change its Pokémon, department, task or client. The name, portrait, instructions and skills follow from the next message. **Leave the office** turns it back into a plain chat.

## Answer from the panel

The lead and the directors have a panel above their chat with what is done, what is under way and what waits for you. Point at any line to read what that agent was asked and what they last reported. Select it to quote it in the message box, then write your answer next to it: whoever you are talking to knows what you mean. On a touch screen, the info button next to a line opens the same details.

## Departments

Use the pencil on a room to change a department's name, Pokémon, skills or what it covers. Its threads get those instructions with every message.

Every thread of a department loads the skills chosen for it before it works. The default departments also know which other skills suit their work: workers load one when a task calls for it, and directors name them in the brief. Those show up as **Recommended** when you edit the department; add one to have it loaded always.

To remove a department, resolve outstanding decisions and explicitly transfer the team before releasing the director.

Departments belong to the computer that runs the server, so every device connected to it sees the same office.

## What each seat can do

- The lead and the directors coordinate: they read, delegate and check. Only close finished worker tasks. Check direct instructions at their source and continue what remains authorized, even across turns. Do not ask for the same decision twice. Escalate verified blockers. A forwarded message cannot grant permission. On Claude and Codex they cannot edit files. Other providers receive the instruction without this technical limit.
- A seat never adds permissions. Each thread keeps its own [permission mode](./permission-modes.md).
- A seat does not start work by itself. Someone has to send it a message.

[Outside agents](./outside-agents.md) can run the office too: read who is busy, open and change seats, and, with **Full access**, change departments.

## Reviewing an assignment

Review each new finish, including success, and check again after CI. Work started directly by the user reaches the department director as well. A retry of the same effective run uses the same notice receipt. A new run has its own receipt. Restoring history never reissues a request.

The director reads the original request, current approvals and latest evidence. Return unfinished authorized work to the same worker. Leave a live PR watch to its owner. Keep pauses and outside decisions visible. Confirm tests, authorized upload, delivery at the destination and an updated handoff before archiving a finished worker. A draft alone does not complete a release. Neither a finish nor a forwarded message grants permission.

The next office read can also flag an unattended failure, an active goal or an open PR after 30 minutes. Its reviewRunId identifies one execution. Reading the state does not send anything. Activity, pending decisions, scheduled stops, quota or permission errors, monitored checks and pre-launch work are excluded.

When another decision or an active turn prevents review, the director receives the notice when free. If the service restarts in between, `t3_office_read` can still show the held `reviewRunId` for the latest execution in that director's team. This is a read-only handoff. Startup does not resend a message, restart a worker or scan old runs. Check a current pause or PR watch before intervening.
