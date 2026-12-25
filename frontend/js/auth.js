"use strict";

document.addEventListener("DOMContentLoaded", () => {

    /* ========================================
       UPREVIX AUTHENTICATION SYSTEM
       STEP 77.4 - REAL BACKEND INTEGRATION
    ======================================== */

    const API_BASE = ["localhost", "127.0.0.1"]
        .includes(window.location.hostname)
        ? `${window.location.protocol}//${window.location.hostname}:5000/api/auth`
        : "/api/auth";

    const loginForm =
        document.getElementById("loginForm");

    const registerForm =
        document.getElementById("registerForm");

    const forgotPasswordForm =
        document.getElementById("forgotPasswordForm");


    /* ========================================
       AUTHENTICATION API REQUEST
    ======================================== */

    async function authRequest(endpoint, body) {

        const response = await fetch(
            `${API_BASE}/${endpoint}`,
            {
                method: "POST",

                credentials: "include",

                headers: {
                    "Content-Type": "application/json"
                },

                body: JSON.stringify(body),

                cache: "no-store"
            }
        );

        const data = await response.json()
            .catch(() => null);

        if (!response.ok || data?.success !== true) {

            throw new Error(
                typeof data?.message === "string"
                    ? data.message
                    : "Request failed. Please try again."
            );

        }

        return data;

    }


    /* ========================================
       REFRESH LUCIDE ICONS
    ======================================== */

    function refreshIcons() {

        if (window.lucide) {

            window.lucide.createIcons();

        }

    }


    /* ========================================
       PASSWORD SHOW / HIDE
    ======================================== */

    const passwordButtons =
        document.querySelectorAll(".toggle-password");

    passwordButtons.forEach(button => {

        button.addEventListener("click", () => {

            const targetId = button.dataset.target;

            const passwordInput =
                document.getElementById(targetId);

            if (!passwordInput) return;

            const isHidden =
                passwordInput.type === "password";

            passwordInput.type =
                isHidden ? "text" : "password";

            button.innerHTML = isHidden
                ? '<i data-lucide="eye-off"></i>'
                : '<i data-lucide="eye"></i>';

            const label = isHidden
                ? "Hide password"
                : "Show password";

            button.setAttribute("aria-label", label);

            button.setAttribute("data-tooltip", label);

            button.setAttribute(
                "aria-pressed",
                String(isHidden)
            );

            refreshIcons();

        });

    });


    /* ========================================
       CAPS LOCK DETECTION
    ======================================== */

    const passwordInputs = document.querySelectorAll(

        'input[autocomplete="current-password"], ' +
        'input[autocomplete="new-password"]'

    );

    const capsLockWarning =
        document.getElementById("capsLockWarning");

    function checkCapsLock(event) {

        if (!capsLockWarning) return;

        if (
            typeof event.getModifierState !== "function"
        ) return;

        capsLockWarning.hidden =
            !event.getModifierState("CapsLock");

    }

    passwordInputs.forEach(input => {

        input.addEventListener(
            "keydown",
            checkCapsLock
        );

        input.addEventListener(
            "keyup",
            checkCapsLock
        );

        input.addEventListener("blur", () => {

            if (capsLockWarning) {

                capsLockWarning.hidden = true;

            }

        });

    });


    /* ========================================
       FORM ERROR HANDLING
    ======================================== */

    function showError(input, message) {

        if (!input) return;

        const errorElement =
            document.getElementById(
                `${input.id}Error`
            );

        input.setAttribute(
            "aria-invalid",
            "true"
        );

        input.closest(".auth-input")
            ?.classList.add("invalid");

        if (errorElement) {

            errorElement.textContent = message;

            input.setAttribute(
                "aria-describedby",
                errorElement.id
            );

        }

    }

    function clearError(input) {

        if (!input) return;

        const errorElement =
            document.getElementById(
                `${input.id}Error`
            );

        input.removeAttribute("aria-invalid");

        input.closest(".auth-input")
            ?.classList.remove("invalid");

        if (errorElement) {

            errorElement.textContent = "";

        }

    }


    /* ========================================
       STATUS MESSAGE
    ======================================== */

    function showStatus(
        element,
        message,
        type = "info"
    ) {

        if (!element) return;

        element.hidden = false;

        element.className =
            `auth-status ${type}`;

        element.textContent = message;

    }

    function hideStatus(element) {

        if (!element) return;

        element.hidden = true;

        element.textContent = "";

        element.className = "auth-status";

    }


    /* ========================================
       EMAIL VALIDATION
    ======================================== */

    function isValidEmail(input) {

        if (!input) return false;

        return (

            input.value.trim().length > 0 &&

            input.value.trim().length <= 254 &&

            input.validity.valid

        );

    }


    /* ========================================
       LOGIN FORM
    ======================================== */

    if (loginForm) {

        const email =
            document.getElementById("email");

        const password =
            document.getElementById("password");

        const loginSubmit =
            document.getElementById("loginSubmit");

        const loginStatus =
            document.getElementById("loginStatus");

        const rememberMe =
            document.getElementById("rememberMe");

        let loginSubmitting = false;


        /* LOGIN VALIDATION */

        function validateLogin() {

            let valid = true;

            clearError(email);

            clearError(password);

            if (!isValidEmail(email)) {

                showError(
                    email,
                    "Please enter a valid email address."
                );

                valid = false;

            }

            if (!password.value.length) {

                showError(
                    password,
                    "Please enter your password."
                );

                valid = false;

            }

            if (!valid) {

                loginForm.querySelector(
                    '[aria-invalid="true"]'
                )?.focus();

            }

            return valid;

        }


        /* REAL LOGIN API */

        loginForm.addEventListener(
            "submit",
            async event => {

                event.preventDefault();

                if (loginSubmitting) return;

                hideStatus(loginStatus);

                if (!validateLogin()) return;

                loginSubmitting = true;

                if (loginSubmit) {

                    loginSubmit.disabled = true;

                }

                showStatus(
                    loginStatus,
                    "Signing in...",
                    "info"
                );

                try {

                    await authRequest("login", {

                        email: email.value.trim(),

                        password: password.value

                    });

                    showStatus(
                        loginStatus,
                        "Login successful!",
                        "success"
                    );

                    window.location.assign(
                        "dashboard.html"
                    );

                } catch (error) {

                    showStatus(

                        loginStatus,

                        error instanceof TypeError
                            ? "Unable to reach the server. Please check your connection."
                            : error.message,

                        "error"

                    );

                } finally {

                    loginSubmitting = false;

                    if (loginSubmit) {

                        loginSubmit.disabled = false;

                    }

                }

            }
        );


        /* CLEAR LOGIN ERRORS */

        email.addEventListener("input", () => {

            clearError(email);

            hideStatus(loginStatus);

        });

        password.addEventListener("input", () => {

            clearError(password);

            hideStatus(loginStatus);

        });


        /* ========================================
           REMEMBER ME

           Disabled until persistent sessions
           are supported securely by the backend.
        ======================================== */

        rememberMe?.addEventListener(
            "change",
            () => {

                hideStatus(loginStatus);

            }
        );

        if (rememberMe) {

            rememberMe.checked = false;

            rememberMe.disabled = true;

            rememberMe.title =
                "Remember me is not available in this version.";

        }

        loginForm.noValidate = true;

        if (loginSubmit) {

            loginSubmit.disabled = false;

        }

    }


    /* ========================================
       FORGOT PASSWORD POPUP
    ======================================== */

    const forgotPasswordBtn =
        document.getElementById(
            "forgotPasswordBtn"
        );

    const forgotPasswordModal =
        document.getElementById(
            "forgotPasswordModal"
        );

    const closeForgotPassword =
        document.getElementById(
            "closeForgotPassword"
        );

    const resetEmail =
        document.getElementById("resetEmail");

    const resetStatus =
        document.getElementById("resetStatus");

    const resetSubmit =
        document.getElementById("resetSubmit");


    forgotPasswordBtn?.addEventListener(
        "click",
        () => {

            if (!forgotPasswordModal) return;

            hideStatus(resetStatus);

            const loginEmail =
                document.getElementById("email");

            if (resetEmail) {

                resetEmail.value =
                    loginEmail?.value || "";

            }

            if (!forgotPasswordModal.open) {

                forgotPasswordModal.showModal();

            }

            resetEmail?.focus();

        }
    );


    closeForgotPassword?.addEventListener(
        "click",
        () => {

            forgotPasswordModal?.close();

        }
    );


    /* CLOSE POPUP WHEN CLICKING OUTSIDE */

    forgotPasswordModal?.addEventListener(
        "click",
        event => {

            if (
                event.target !== forgotPasswordModal
            ) return;

            const rect =
                forgotPasswordModal
                    .getBoundingClientRect();

            const outside =

                event.clientX < rect.left ||

                event.clientX > rect.right ||

                event.clientY < rect.top ||

                event.clientY > rect.bottom;

            if (outside) {

                forgotPasswordModal.close();

            }

        }
    );


    forgotPasswordModal?.addEventListener(
        "close",
        () => {

            hideStatus(resetStatus);

            forgotPasswordBtn?.focus();

        }
    );


    /* ========================================
       PASSWORD RESET FORM

       Backend endpoint is not available yet.
       Do not display fake email success.
    ======================================== */

    forgotPasswordForm?.addEventListener(
        "submit",
        event => {

            event.preventDefault();

            hideStatus(resetStatus);

            if (!isValidEmail(resetEmail)) {

                showStatus(

                    resetStatus,

                    "Please enter a valid email address.",

                    "error"

                );

                resetEmail?.focus();

                return;

            }

            showStatus(

                resetStatus,

                "Password reset is not available in this version. No reset email has been sent.",

                "info"

            );

        }
    );


    resetEmail?.addEventListener(
        "input",
        () => {

            hideStatus(resetStatus);

        }
    );

    if (forgotPasswordForm) {

        forgotPasswordForm.noValidate = true;

    }

    if (resetSubmit) {

        resetSubmit.disabled = false;

    }


    /* ========================================
       REGISTER FORM ELEMENTS
    ======================================== */

    const registerName =
        document.getElementById("registerName");

    const registerEmail =
        document.getElementById("registerEmail");

    const registerPassword =
        document.getElementById("registerPassword");

    const confirmPassword =
        document.getElementById("confirmPassword");

    const termsCheckbox =
        document.getElementById("termsCheckbox");

    const registerSubmit =
        document.getElementById("registerSubmit");

    const registerStatus =
        document.getElementById("registerStatus");


    /* ========================================
       PASSWORD STRENGTH INDICATOR
    ======================================== */

    const passwordStrength =
        document.getElementById("passwordStrength");

    const strengthText =
        document.getElementById("strengthText");


    function getPasswordChecks(password) {

        return {

            length: password.length >= 12,

            uppercase: /[A-Z]/.test(password),

            lowercase: /[a-z]/.test(password),

            number: /[0-9]/.test(password),

            special: /[^A-Za-z0-9\s]/.test(password)

        };

    }


    function updatePasswordStrength() {

        if (!registerPassword) return;

        const password =
            registerPassword.value;

        const checks =
            getPasswordChecks(password);

        let score = 0;

        Object.values(checks).forEach(check => {

            if (check) score++;

        });

        let strength = "";

        let label = "Password strength";

        if (password.length > 0) {

            if (!checks.length || score <= 2) {

                strength = "weak";

                label = "Weak password";

            } else if (score === 3) {

                strength = "fair";

                label = "Fair password";

            } else if (score === 4) {

                strength = "good";

                label = "Good password";

            } else {

                strength = "strong";

                label = "Strong password";

            }

        }

        if (passwordStrength) {

            passwordStrength.dataset.strength =
                strength;

        }

        if (strengthText) {

            strengthText.textContent = label;

        }


        /* UPDATE PASSWORD REQUIREMENTS */

        document.querySelectorAll(
            "[data-requirement]"
        ).forEach(item => {

            const requirement =
                item.dataset.requirement;

            const valid =
                Boolean(checks[requirement]);

            item.classList.toggle(
                "valid",
                valid
            );

            const oldIcon =
                item.querySelector("svg, i");

            if (oldIcon) {

                const icon =
                    document.createElement("i");

                icon.setAttribute(

                    "data-lucide",

                    valid
                        ? "check-circle"
                        : "circle"

                );

                oldIcon.replaceWith(icon);

            }

        });

        refreshIcons();

    }


    registerPassword?.addEventListener(
        "input",
        updatePasswordStrength
    );


    /* ========================================
       CONFIRM PASSWORD MATCHING
    ======================================== */

    function checkPasswordMatch() {

        if (

            !registerPassword ||

            !confirmPassword

        ) return true;

        if (

            confirmPassword.value !==
            registerPassword.value

        ) {

            showError(

                confirmPassword,

                "Passwords do not match."

            );

            return false;

        }

        clearError(confirmPassword);

        return true;

    }


    confirmPassword?.addEventListener(
        "input",
        () => {

            if (confirmPassword.value.length) {

                checkPasswordMatch();

            } else {

                clearError(confirmPassword);

            }

        }
    );


    registerPassword?.addEventListener(
        "input",
        () => {

            if (confirmPassword?.value.length) {

                checkPasswordMatch();

            }

        }
    );


    /* ========================================
       REGISTER FORM VALIDATION
    ======================================== */

    function validateRegister() {

        let valid = true;

        const name =
            registerName?.value.trim() || "";

        const password =
            registerPassword?.value || "";

        [

            registerName,

            registerEmail,

            registerPassword,

            confirmPassword

        ].forEach(clearError);


        /* NAME VALIDATION */

        if (name.length < 2 || name.length > 80) {

            showError(

                registerName,

                "Please enter a name between 2 and 80 characters."

            );

            valid = false;

        }


        /* EMAIL VALIDATION */

        if (!isValidEmail(registerEmail)) {

            showError(

                registerEmail,

                "Please enter a valid email address."

            );

            valid = false;

        }


        /* PASSWORD VALIDATION */

        if (password.length < 12) {

            showError(

                registerPassword,

                "Password must contain at least 12 characters."

            );

            valid = false;

        } else if (

            new TextEncoder()
                .encode(password).length > 72

        ) {

            showError(

                registerPassword,

                "Password is too long. Please use a shorter password."

            );

            valid = false;

        }


        /* CONFIRM PASSWORD VALIDATION */

        if (!confirmPassword?.value) {

            showError(

                confirmPassword,

                "Please confirm your password."

            );

            valid = false;

        } else if (!checkPasswordMatch()) {

            valid = false;

        }


        /* TERMS VALIDATION */

        if (!termsCheckbox?.checked) {

            showStatus(

                registerStatus,

                "Please review and accept the required terms.",

                "error"

            );

            valid = false;

        }


        /* FOCUS FIRST INVALID FIELD */

        if (!valid) {

            const firstInvalid =
                registerForm.querySelector(
                    '[aria-invalid="true"]'
                );

            if (firstInvalid) {

                firstInvalid.focus();

            } else {

                termsCheckbox?.focus();

            }

        }

        return valid;

    }


    /* ========================================
       REAL REGISTRATION API
    ======================================== */

    if (registerForm) {

        let registerSubmitting = false;

        registerForm.addEventListener(
            "submit",
            async event => {

                event.preventDefault();

                if (registerSubmitting) return;

                hideStatus(registerStatus);

                if (!validateRegister()) return;

                registerSubmitting = true;

                if (registerSubmit) {

                    registerSubmit.disabled = true;

                }

                showStatus(

                    registerStatus,

                    "Creating your account...",

                    "info"

                );

                try {

                    await authRequest("register", {

                        name:
                            registerName.value.trim(),

                        email:
                            registerEmail.value.trim(),

                        password:
                            registerPassword.value

                    });

                    showStatus(

                        registerStatus,

                        "Account created successfully!",

                        "success"

                    );

                    window.location.assign(
                        "login.html"
                    );

                } catch (error) {

                    showStatus(

                        registerStatus,

                        error instanceof TypeError
                            ? "Unable to reach the server. Please check your connection."
                            : error.message,

                        "error"

                    );

                } finally {

                    registerSubmitting = false;

                    if (registerSubmit) {

                        registerSubmit.disabled = false;

                    }

                }

            }
        );


        /* CLEAR REGISTRATION ERRORS */

        [

            registerName,

            registerEmail,

            registerPassword

        ].forEach(input => {

            input?.addEventListener(
                "input",
                () => {

                    clearError(input);

                    hideStatus(registerStatus);

                }
            );

        });


        termsCheckbox?.addEventListener(
            "change",
            () => {

                hideStatus(registerStatus);

            }
        );


        registerForm.noValidate = true;

        if (registerSubmit) {

            registerSubmit.disabled = false;

        }

    }


    /* ========================================
       KEYBOARD SHORTCUT LABEL
    ======================================== */

    const isMac =
        /Mac|iPhone|iPad/.test(
            navigator.platform
        );

    document.querySelectorAll(
        ".auth-shortcut-text"
    ).forEach(element => {

        element.textContent = isMac

            ? "⌘ + Enter to submit"

            : "Ctrl + Enter to submit";

    });


    /*
       Actual keyboard shortcut functionality
       is handled by shortcuts.js.
    */


    /* ========================================
       INITIALIZE AUTHENTICATION PAGE
    ======================================== */

    updatePasswordStrength();

    refreshIcons();

});