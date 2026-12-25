# What the check promises

The requirements behind `fraktul check`, for fraktul's own map: `requirements:` in `model.yaml` reads this file, and the
tour "Keep the map true" says at each stop which one it shows.

### CHECK-1: Everything the model names exists

Every file and function a block, a box or a note points at is in the repo and tracked by git.

### CHECK-2: Every link inside a diagram leads somewhere

A box that opens something, a box inside another block, and a block drawn open all have to be there.

### CHECK-3: A tour cannot break

Each stop's view, highlighted boxes, narration cues, next stop and branches exist.

### CHECK-4: New code cannot stay off the map unseen

Files the model asks to cover and does not mention are listed, and fail the strict check.

### CHECK-5: A team can set its own bar

The model can ask for a number of tours and for how many levels each block opens.

### CHECK-6: One command, one answer

It passes or fails, with a list of what to fix, so CI can run it on every push.

### CHECK-7: A requirement nobody drew is listed

So is a tour stop or a block that should say which requirement it comes from and does not.

### CHECK-8: The check needs no network

It reads the model, the files git tracks and nothing else.
