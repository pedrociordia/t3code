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

## Reviewing a stopped assignment

The existing failure row shows when a new failed turn has been idle for 30 minutes. The director sees its stable reviewRunId in the next office read. Repeated reads show the same state, without sending messages or scheduling work. Only a request started here since launch qualifies. A stop, a pending decision, a later report, a quota or permission error, and recovered earlier work are excluded. Check the latest directions before returning authorized work to the same worker. Restoring a conversation does not repeat an assignment.
