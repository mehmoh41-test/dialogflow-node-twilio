require('dotenv').config();

const accountSid = process.env.TWILIO_ACCOUNT_SID;
const authToken = process.env.TWILIO_AUTH_TOKEN;
const client = require('twilio')(accountSid, authToken);

client.messages
    .create({
                from: 'whatsapp:+14155238886',
        // contentSid: 'HXb5b62575e6e4ff6129ad7c8efe1f983e',
        body: "hi there I am mehdi mohammadi here testing twilio",
        to: 'whatsapp:+923141166404'
    })
    .then(message => console.log(message.sid))