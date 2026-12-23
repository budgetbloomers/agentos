# Spec 089: Any dates on Vehicle Tracking

**Status:** BUILT on `feat/086-store-overwrite`, not live. **Date:** 2026-12-23
**Asked (owner):** "add a free date picker to VT, so if I upload active and inactive for the 23 the latest data will show with the cancellations as well"

The VT pages could only show a business month (26th to 25th), a week or one day of it. Cancelled was counted only against the day of
the SALE, so a contract cancelled on the 23rd that was sold on the 10th showed nowhere on the 23rd.

## Requirements

- **R1** VT Report and VT Month to Date carry From and To, plus "Latest day" and "Last 7 days". Both pages share one choice and
  paint one view (`VTPages.renderRange`), so they cannot disagree. Weekly and Daily keep their weeks and days.
- **R2** To left empty, and both quick buttons, follow the newest committed upload. A new upload moves them with no click.
- **R3** The view shows, for the dates: sales made and what became of them; and by their OWN day whatever the sale day: fitments
  done, missed appointments and **cancellations** (new: `canDone`, the day the case became cancelled).
- **R4** Statuses are as at the newest upload, capped at the end of the business month the To date falls in: the rule of the
  Weekly page. A range equal to one of its weeks gives exactly that week's figures.
- **R5** Filters (team leader, sub-campaign, lead source) and Export work on it. Teams are the Agent List of the To date's month.
- **R6** At most 93 days (the campaign manager's limit). Dates the wrong way round are swapped. Longer is refused in words.
- **R7** Honest states: the day BI Inactive is loaded to stands beside Cancellations, days with a missing upload are named, and
  sales with no sale date from Schedulers Data yet are counted aloud, because they sit on the day an upload first carried them.
- **R8** No score in this view: a score is a business month. Without a range the engine's model and digest are unchanged.
- **R9** Choosing a business month, or Clear, goes back.

Guards: `verify-vt-engine` R089, `verify-vt-pages` P18.
