/**
 * Officer app strings, screens O1-O12 (design-flows section 2). Wording follows DESIGN_RULES section 7.
 * `{name}` marks a value filled in by `t(key, lang, { name })`. Keys ending `.one` and `.other` are the
 * singular and plural forms; the caller picks one by count.
 * Not here (shared with the admin panel, owned by packages/ui): strength words, role labels,
 * explanation template keys, entity type names, language names.
 */
export const en = {
  title: "TraceX Officer",

  "nav.back": "Back",
  "nav.myCases": "My cases",
  "nav.signOut": "Sign out",

  // O1 Sign in
  "signIn.title": "Sign in",
  "signIn.userId": "Your user ID",
  "signIn.password": "Your password",
  "signIn.show": "Show",
  "signIn.hide": "Hide",
  "signIn.showLabel": "Show password",
  "signIn.hideLabel": "Hide password",
  "signIn.submit": "Sign in",
  "signIn.working": "Signing you in...",
  "signIn.forgot": "Forgot your password? Ask your admin.",
  "signIn.missing": "Please write your user ID and your password.",
  "signIn.error": "We could not sign you in. Check your user ID and password.",
  "signIn.tooManyTries": "Too many tries. Please wait 15 minutes, then try again.",
  "signIn.needed": "Please sign in to open this page. You will go back to it after you sign in.",

  // Set your password (first password with a setup code, TIR-115)
  "signIn.setPassword": "Set your password",
  "setup.title": "Set your password",
  "setup.intro": "Ask a senior officer for your setup code. Each code works one time.",
  "setup.userId": "Your user ID",
  "setup.code": "Setup code",
  "setup.codeHint": "Dashes and capital letters do not matter.",
  "setup.newPassword": "New password",
  "setup.passwordHint": "Use at least 12 characters. Do not use your user ID.",
  "setup.submit": "Set password",
  "setup.working": "Setting your password...",
  "setup.missingUserId": "Please write your user ID.",
  "setup.missingCode": "Please write your setup code.",
  "setup.missingPassword": "Please write a new password.",
  "setup.error": "We could not set your password. Check your user ID and your setup code.",
  "setup.weak":
    "This password is too weak. Use at least 12 characters. Do not use your user ID or a common password.",
  "setup.done": "Your password is set. Now sign in.",
  "setup.back": "Back to sign in",

  // O2 My cases
  "cases.title": "My cases",
  "cases.intro": "Choose a case to open.",
  "cases.searchLabel": "Search by case number",
  "cases.searchButton": "Search",
  "cases.opened": "Opened {date}",
  "cases.otherCases.one": "1 item appears in other cases",
  "cases.otherCases.other": "{n} items appear in other cases",
  "cases.showMore": "Show more",
  "cases.loading": "Loading your cases...",
  "cases.empty": "No cases yet.",
  "cases.emptyHint": "Ask your supervisor to add your cases.",
  "cases.noResults": "No case of yours has that number.",
  "cases.noResultsHint": "Check the number and search again.",
  "cases.accessApproved": "Your request for access was approved.",
  "cases.seeCase": "See the case",

  // O3 Case
  "case.title": "Case {number}",
  "case.subtitle": "People, phone numbers, bank accounts and vehicles in this case",
  "case.group.person": "People ({n})",
  "case.group.phone": "Phone numbers and UPI IDs ({n})",
  "case.group.account": "Bank accounts ({n})",
  "case.group.vehicle": "Vehicles ({n})",
  "case.groupEmpty": "None in this case.",
  "case.groupMore": "More items are available. Choose Show more below.",
  "case.alsoIn.one": "Also in 1 case",
  "case.alsoIn.other": "Also in {n} cases",
  "case.onlyHere": "Only in this case",
  "case.org": "Organisation",
  "case.hiddenConnection": "Also in another police area",
  "case.pleaseCheck": "Please check",
  "case.upiId": "UPI ID",

  // O4 Item
  "item.typeIn.person": "Person in Case {number}",
  "item.typeIn.phone": "Phone number in Case {number}",
  "item.typeIn.account": "Bank account in Case {number}",
  "item.typeIn.vehicle": "Vehicle in Case {number}",
  "item.showOther": "Show other cases",
  "item.onlyHere": "This appears only in this case.",

  // O5 Also appears in
  "also.title": "Also appears in",
  "also.intro": "{value} also appears in these cases.",
  "also.caseLine": "Case {number}, {title}",
  "also.whyLinked": "See why these are linked",
  "also.checkThis": "Check this",
  "also.loadingMore": "Loading more cases.",
  "also.showMore": "Show more cases",
  "also.empty": "There are no other cases to show.",
  "also.emptyHint": "It is only in this case so far. Go back to the case to see its other items.",

  // O6 Why linked
  "why.titleStrong": "Why these are linked",
  "why.titlePossible": "Please check this link",
  "why.confirm": "Confirm they are the same",
  "why.reject": "They are not the same",
  "why.undo": "Undo this link",
  "why.reopen": "Open this link again",
  "why.autoNote": "This was linked automatically. You can undo it if it is wrong.",
  "why.autoAskSupervisor":
    "This was linked automatically. If they are not the same, ask a supervisor to undo it.",
  "why.sourcesHelp":
    "FIR is the police report. CDR is the phone company's call record. SDR is the phone company's record of who owns a number. Line is the line number on that page.",
  "why.saving": "Saving your decision...",
  "why.cannot.lookOnly":
    "You can look at this link but not decide it. Ask your investigating officer or supervisor.",
  "why.cannot.notBothCases": "You do not have access to both cases.",
  "why.cannot.twoAreas": "This link joins two police areas. Only a senior officer can decide it.",
  "why.cannot.notBothAreas": "You do not cover both police areas.",

  // O7 Reject and undo check
  "reject.title": "Mark as not the same?",
  "reject.body": "The two records will no longer be shown as the same.",
  "reject.reasonLabel": "Why are they not the same?",
  "reject.reasonMissing": "Please write your reason.",
  "reject.goBack": "No, go back",
  "reject.confirm": "Yes, they are not the same",
  "undo.title": "Undo this link?",
  "undo.body": "The two records will no longer be shown as the same.",
  "undo.reasonLabel": "Why are you undoing it?",
  "undo.reasonMissing": "Please write your reason.",
  "undo.goBack": "No, go back",
  "undo.confirm": "Yes, undo",
  "reopen.title": "Open this link again?",
  "reopen.body":
    "The two records will be shown as a possible match again. Someone can then check them.",
  "reopen.reasonLabel": "Why are you opening it again?",
  "reopen.goBack": "No, go back",
  "reopen.confirm": "Yes, open it again",

  // O8 Link decided
  "decided.confirmed": "You confirmed this link. The two records are now shown as the same.",
  "decided.rejected":
    "You marked them as not the same. If this was a mistake, ask your supervisor.",
  "decided.undone": "Your decision was undone.",
  "decided.reopened": "You opened this link again. It is waiting for a decision.",
  "decided.checkAgain": "Check this link again",
  "decided.undo": "Undo",
  "decided.backToCase": "Back to this case",

  // O9 Other police area
  "restricted.title": "Another police area",
  "restricted.body": "{item} also appears in a case in another police area.",
  "restricted.cannotSee": "You cannot see that case.",
  "restricted.whyNoReason": "We do not show why it matches. That would show the other case.",
  "restricted.howToSee": "To see the case and the reason, ask for access.",
  "restricted.waitForAnswer": "To see the case and the reason, wait for the answer.",
  "restricted.ask": "Ask for access",
  "restricted.pending": "Request sent on {date}. We will tell you when it is decided.",
  "restricted.refused": "Access was not given.",
  "restricted.refusedNote": "Note from the other police area: {note}",
  "restricted.askAgain": "Ask again",
  "restricted.cooldown": "You can ask again 24 hours after the answer.",
  "restricted.tooManyWaiting": "You have 10 requests waiting. Please wait for an answer.",

  // O10 Ask for access
  "access.title": "Ask for access",
  "access.intro": "Tell the other police area why you need to see this case.",
  "access.who": "A supervisor or senior officer of that police area decides.",
  "access.once": "Send it once. You do not need to send it again.",
  "access.reasonLabel": "Your reason",
  "access.reasonHint": "10 to 500 characters. Do not write names or phone numbers.",
  "access.send": "Send request",
  "access.cancel": "Cancel",
  "access.sending": "Sending your request...",
  "access.errorEmpty": "Please write your reason.",
  "access.errorShort": "Please write a little more: at least 10 characters.",
  "access.errorLong": "Please shorten your reason: at most 500 characters.",
  "access.errorPhone": "Please remove the phone number. Write the reason in words only.",
  "access.errorAccount": "Please remove the account number. Write the reason in words only.",
  "access.alreadyOpen":
    "A request for this item is already open. Please wait for the answer. You do not need to send it again.",

  // O11 Request sent
  "sent.message": "Request sent. We will tell you when it is decided.",
  "sent.who": "A supervisor or senior officer of the other police area decides.",
  "sent.where": "You will see the answer on My cases and on the item.",
  "sent.expires": "A request ends after 7 days with no answer. You can then ask again.",
  "sent.back": "Back to this case",
  "sent.none": "You have no waiting request for this item.",

  // O12 States
  "state.loading": "Loading...",
  "state.loadingLong": "This is taking long. Please wait or try again.",
  "state.noConnection": "No connection. Nothing was changed.",
  "state.serverProblem": "Something went wrong on our side. Nothing was changed.",
  "state.serverHelp": "If it keeps happening, tell your admin.",
  "state.tryAgain": "Try again",
  "state.notAllowed": "You do not have access to this.",
  "state.notFound": "We could not find this. It may have been removed. Go back to your cases.",
  "state.backToCases": "Back to my cases",
  "state.notFoundTitle": "Not found",
  "state.problemTitle": "Something went wrong",
  "state.changedMeanwhile":
    "This link changed while you were looking. Nothing was changed. Please check it again.",
  "state.busy": "The system is busy. Please try again in a moment.",
  "state.somethingMissing": "Something is missing. Please check what you wrote.",
  "state.sessionEnding":
    "You will be signed out in 2 minutes. Your decisions are already saved. Sign in again after.",
  "state.sessionEnded": "Your session has ended. Please sign in again.",
  // Added with the screens
  "item.fact.age": "Age",
  "item.fact.address": "Address",
  "item.fact.dob": "Date of birth",
  "item.fact.gender": "Gender",
  "item.fact.relative": "Relative",
  "item.relative.son": "son of {name}",
  "item.relative.daughter": "daughter of {name}",
  "item.relative.wife": "wife of {name}",
  "item.fact.role": "Part in the case",
  "item.fact.locality": "Area",
  "item.fact.district": "District",
  "item.fact.aliases": "Also written as",
  "item.fact.ifsc": "Bank branch code",
  "why.moreScore": "Match score: {score} (out of 100). Strong match starts at {high}.",
  "why.rawValue": "Case {number}, as written: {text}",
} as const;
