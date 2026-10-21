# TinyUSB upstream example snapshot

The three source files in this folder are unmodified files from TinyUSB **0.19.0**, `examples/device/cdc_msc/src`. The MIT license is included as `LICENSE`.

Source: https://github.com/hathach/tinyusb/tree/0.19.0/examples/device/cdc_msc

These are reference files, not a ready-to-flash board project. The original example exposes CDC plus MSC and echoes serial input. For DEXHAND, use your board's TinyUSB configuration and descriptors, replace the echo `cdc_task()` with `dexhand_tinyusb_task(board_millis())`, and provide the servo callbacks. Do not compile the original example `main.c` alongside another board `main.c`.

To fetch the full pinned stack, run `scripts/fetch-tinyusb.ps1`. Follow TinyUSB's board-specific getting-started instructions. Keep descriptor interfaces and `CFG_TUD_*` options consistent; disabling MSC in config alone does not remove MSC from the descriptors.
