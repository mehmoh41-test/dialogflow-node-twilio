require('dotenv').config();
const dialogflow = require('@google-cloud/dialogflow');
const { WebhookClient, Suggestion } = require('dialogflow-fulfillment');
const express = require("express")
const cors = require("cors");
const accountSid = process.env.TWILIO_ACCOUNT_SID;
const authToken = process.env.TWILIO_AUTH_TOKEN;
const client = require('twilio')(accountSid, authToken);

const app = express();
app.use(express.json())
app.use(express.urlencoded({ extended: true })); // Required for Twilio webhooks
app.use(cors());

const PORT = process.env.PORT || 8080;
app.get('/', (req, res) => {
    res.send("it is working");
});

// Endpoint to generate WhatsApp link for users to initiate contact
app.get('/whatsapp-link', (req, res) => {
    const twilioWhatsAppNumber = '+14155238886'; // Your Twilio WhatsApp number
    const message = encodeURIComponent('Hello, I want to register');
    const whatsappLink = `https://wa.me/${twilioWhatsAppNumber.replace('+', '')}?text=${message}`;
    
    res.json({
        link: whatsappLink,
        instructions: 'Click this link to start a conversation with us on WhatsApp. After you send your first message, we can send you confirmation messages.'
    });
});

// In-memory store for registered users (use database in production)
const registeredUsers = new Map(); // phoneNumber -> { registeredAt: timestamp, lastMessageAt: timestamp }

// Twilio webhook endpoint to receive incoming WhatsApp messages
app.post("/twilio-webhook", async (req, res) => {
    const MessagingResponse = require('twilio').twiml.MessagingResponse;
    const twiml = new MessagingResponse();
    
    const incomingMessage = req.body.Body;
    const fromNumber = req.body.From.replace('whatsapp:', '');
    const toNumber = req.body.To.replace('whatsapp:', '');
    
    console.log("Incoming WhatsApp message:");
    console.log("From:", fromNumber);
    console.log("Message:", incomingMessage);
    
    // Register user - they can now receive messages for 24 hours
    registeredUsers.set(fromNumber, {
        registeredAt: new Date(),
        lastMessageAt: new Date()
    });
    
    console.log(`User ${fromNumber} registered. Can receive messages for 24 hours.`);
    
    // Send automatic response
    twiml.message("Thank you for contacting us! You are now registered. How can we help you?");
    
    res.type('text/xml');
    res.send(twiml.toString());
});

// Helper function to check if user can receive messages (within 24-hour window)
function canSendMessage(phoneNumber) {
    const user = registeredUsers.get(phoneNumber);
    if (!user) {
        return false; // User hasn't initiated contact
    }
    
    const hoursSinceLastMessage = (new Date() - user.lastMessageAt) / (1000 * 60 * 60);
    return hoursSinceLastMessage < 24; // Within 24-hour window
}

// Dialogflow webhook endpoint
app.post("/webhook", async(req, res) => {
    var id = (res.req.body.session).substr(43);
    console.log(id)
    const agent = new WebhookClient({ request: req, response: res });

    function hi(agent) {
        console.log(`intent  =>  hi`);
        agent.add("Hi sir, how can I assist?")
        
    }

    function fallback(agent) {
        console.log("intent => fallback")
        agent.add("fallback from the webhook or server side.")
    }

    async function registration(agent) {
        const { phoneNumber, name, fatherName, email, cnic } = agent.parameters;
        agent.add(`Thank you for your interest!\n
We successfully collected your data and soon our team will contact you.\n
Your data provided is as below:\n
Your Name: ${name.name}\n
Your Father Name: ${fatherName.name}\n
Your Email is: ${email}\n
Your Phone Number is: ${phoneNumber}\n
Your CNIC number is: ${cnic}\n
Please feel free to contact us in case of any problem.`);
        
        console.log("phone number is", phoneNumber)
        console.log("name is", name.name)
        console.log("fatherName is", fatherName.name)
        console.log("email is", email)
        console.log("cnic is", cnic)

        // Format phone number to E.164 format if needed
        let formattedPhone = String(phoneNumber).trim();
        
        // Remove any spaces, dashes, or other characters
        formattedPhone = formattedPhone.replace(/[\s\-\(\)]/g, '');
        
        if (!formattedPhone.startsWith('+')) {
            // If phone number doesn't start with +, handle Pakistani numbers
            if (formattedPhone.startsWith('0')) {
                // Remove leading 0 and add Pakistan country code
                formattedPhone = '+92' + formattedPhone.substring(1);
            } else if (formattedPhone.startsWith('92')) {
                // Already has country code, just add +
                formattedPhone = '+' + formattedPhone;
            } else {
                // Assume it's a Pakistani number without leading 0
                formattedPhone = '+92' + formattedPhone;
            }
        }
        
        console.log("Original phone number:", phoneNumber);
        console.log("Formatted phone number:", formattedPhone);

        // Check if user can receive messages (within 24-hour window)
        if (!canSendMessage(formattedPhone)) {
            console.warn(`Cannot send message to ${formattedPhone}. User must initiate contact first.`);
            
            // Add instruction to chatbot response
            const twilioWhatsAppNumber = '+14155238886';
            const whatsappLink = `https://wa.me/${twilioWhatsAppNumber.replace('+', '')}?text=Hello`;
            
            agent.add(`\n\n⚠️ To receive WhatsApp confirmation, please send a message to our WhatsApp number first: ${twilioWhatsAppNumber}\nOr click here: ${whatsappLink}`);
            
            // You can still send the confirmation in the chatbot response
            // But WhatsApp message won't be sent
            return; // Exit early, chatbot response already sent above
        }

        try {
            const message = await client.messages.create({
                from: 'whatsapp:+14155238886',
                body: `Thank you for your interest!
We successfully collected your data and soon our team will contact you.
Your data provided is as below:
Your Name: ${name.name}
Your Father Name: ${fatherName.name}
Your Email is: ${email}
Your Phone Number is: ${phoneNumber}
Your CNIC number is: ${cnic}
Please feel free to contact us in case of any problem.`,
                to: `whatsapp:${formattedPhone}`
            });
            console.log("Message sent successfully! SID:", message.sid);
            console.log("Message status:", message.status);
            console.log("Message error code:", message.errorCode);
            console.log("Message error message:", message.errorMessage);
            
            // Update last message timestamp to extend 24-hour window
            const user = registeredUsers.get(formattedPhone);
            if (user) {
                user.lastMessageAt = new Date();
            }
            
            // Check message status after a short delay
            setTimeout(async () => {
                try {
                    const messageStatus = await client.messages(message.sid).fetch();
                    console.log("Message status update:", {
                        sid: messageStatus.sid,
                        status: messageStatus.status,
                        errorCode: messageStatus.errorCode,
                        errorMessage: messageStatus.errorMessage,
                        dateSent: messageStatus.dateSent
                    });
                } catch (err) {
                    console.error("Error fetching message status:", err.message);
                }
            }, 2000);
        } catch (error) {
            console.error("Error sending WhatsApp message:", error.message);
            console.error("Error code:", error.code);
            console.error("Error details:", error);
        }
    }

    let intentMap = new Map();
    intentMap.set('Default Welcome Intent', hi);
    intentMap.set('Default Fallback Intent', fallback);
    intentMap.set('Default Welcome Intent', hi);
    intentMap.set('registration', registration);
    agent.handleRequest(intentMap);
})
app.listen(PORT, () => {
    console.log(`server is running on port ${PORT}`);
});