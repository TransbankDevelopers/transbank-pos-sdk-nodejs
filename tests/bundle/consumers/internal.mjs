import("transbank-pos-sdk/dist/connection.js").catch(({ code }) => {
    console.log(code);
});
