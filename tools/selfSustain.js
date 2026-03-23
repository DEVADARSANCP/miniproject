// mineflayer-auto-eat v5+ is ESM-only, so we use dynamic import()
let autoEatLoaded = false;

function selfSustain(bot) {
    console.error("Self sustain bot loaded")

    bot.once('spawn', async () => {
        if (autoEatLoaded) return;

        try {
            const { loader: autoEat } = await import('mineflayer-auto-eat');
            bot.loadPlugin(autoEat);

            // autoEat needs a tick to register on the bot
            await new Promise(r => setTimeout(r, 500));

            bot.autoEat.enableAuto()

            bot.autoEat.options = {
                priority: 'foodPoints',
                startAt: 4,
                bannedFood: ['rotten_flesh', 'spider_eye']
            }

            bot.autoEat.on('eatStart', (opts) => {
                console.error(`Started eating ${opts.food.name} in ${opts.offhand ? 'offhand' : 'hand'}`)
            })

            bot.autoEat.on('eatFinish', (opts) => {
                console.error(`Finished eating ${opts.food.name}`)
            })

            bot.autoEat.on('eatFail', (error) => {
                console.error('Eating failed:', error)
            })

            autoEatLoaded = true;
            console.error('[selfSustain] auto-eat plugin loaded successfully');
        } catch (err) {
            console.error('[selfSustain] Failed to load auto-eat:', err.message);
        }
    })
}

module.exports = selfSustain