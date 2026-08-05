import nodemailer from "nodemailer";

const transporter = nodemailer.createTransport({
  service: "gmail",
  auth: {
    user: process.env.EMAIL_USER,
    pass: process.env.EMAIL_PASSWORD,
  },
});


export const sendEmail = async (
  to: string,
  subject: string,
  message: string
) => {

  try {

    await transporter.sendMail({
      from: process.env.EMAIL_USER,
      to,
      subject,
      html: message,
    });

    console.log("Email sent successfully");

  } catch(error) {

    console.error("Email sending failed:", error);

    throw error;
  }

};