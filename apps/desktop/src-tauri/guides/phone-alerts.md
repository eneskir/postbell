# Send a phone alert when posts are waiting

Use this when the designer wants to know, away from the computer, that posts wait for a decision. You write a small script that asks Postbell and sends a short message to the designer's phone. Postbell itself sends nothing over the internet.

## Agree with the designer first

- The phone app. Suggest a free, open-source push app that accepts plain HTTP posts, and let the designer choose and install it.
- What to send. Default: only a number, such as "3 posts are waiting". Post texts, brand names and links stay out unless the designer asks for them, because the message passes through the push app's server.
- When to check: once or twice a day is usually enough.

## Set up the channel

- Many of these apps let anyone who knows a channel's name read it. Make a long random name, at least 20 letters and digits, and treat it like a password.
- Keep the name in a file next to the script, not in the script, on a board or in a post.
- If the app offers access tokens, the designer creates one and puts it in that file.

## Write the script

- Use a language already installed and only its standard library.
- Start Postbell's tool server with the command you were connected with: the full path of `postbell.exe` and `--mcp`. It reads one JSON-RPC message per line on standard input and answers on standard output.
- Send `initialize`, then `tools/call` for `list_brands`, then `list_posts` for each brand. A tool's answer is JSON text in `result.content[0].text`. Close standard input to stop the server.
- Count the posts whose `decision` is `pending`. Call only `list_brands` and `list_posts`: the script must never create, change or withdraw a post.
- Keep the last count in a file. Send a message only when the number is above zero and has grown, over HTTPS, with a time limit.

## Run it

- Run it once yourself with a test message and ask the designer whether it arrived.
- Offer a task in Windows Task Scheduler and create it only after they agree. Tell them its name and how to remove it. The computer must be on for it to run.
