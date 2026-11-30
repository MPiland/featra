// Stays until its parent lets go of the channel (host-send.test.ts).
process.on("disconnect", () => process.exit(0));
