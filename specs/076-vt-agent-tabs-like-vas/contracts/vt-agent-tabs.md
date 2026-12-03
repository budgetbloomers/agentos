# Contract: the VT agent's tabs and what each holds

Checked in a real browser against a VAS agent's page (`verify-vt-portal`, new section).

| Tab (`.nav-item` text, in order) | Must contain | Must NOT contain |
|---|---|---|
| Today | `.vt-tiles` (6 tiles), the number for today, tracking, the Projected Commission pointer | the VT rating card (`Agent rating` heading / `data-vthow`), `Your help requests` |
| Projected Commission | the spec-075 calculator (unchanged) | — |
| My Progress | in order: head card (name · CB · Vehicle Tracking), the VT rating card, `Your help requests` (when open requests exist), the week table (`.vt-weeks`), the day table (`.vt-days`), `Your support and coaching` | `Next best action` |
| Links | the `Links` card with the same items as a VAS agent | — |

- Tab labels and order equal the VAS agent's list exactly.
- A stored view of `brief` opens Today.
- History month ("(final)"): same four tabs; My Progress still shows coaching; Links still lists the links.
- Leader overlay (`openAgent`): Today block + rating card, "they/their" wording, no `data-vthelp` button — unchanged.
