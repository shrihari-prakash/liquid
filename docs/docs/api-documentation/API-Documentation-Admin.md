---
title: "API-Documentation: Admin"
---

# Introducing Liquid Nitrogen!

To take administrative actions like managing users, connected apps and permissions, it is recommended that you use [The Nitrogen Project](https://github.com/shrihari-prakash/nitrogen) instead of rolling your own admin management portal. Nitrogen seamlessly connects with any Liquid instance with minimal configuration and uses the same administrative APIs under the hood.

If you still want to use the admin APIs for some reason, all of them are documented in this page.

![Liquid Nitrogen](https://github.com/shrihari-prakash/nitrogen/raw/main/images/banner.png)

 

# Admin APIs

Restricted to system admins. Super Admin role has access to all these APIs. To provide access to other users, Super Admin needs to explicitly provide permissions using POST `user/admin-api/access` API. Needs an `authorization_code` grant login.

:::tip

For web applications and admin tools, you can use the official **[liquid-js-sdk](https://www.npmjs.com/package/liquid-js-sdk)** package to call all Admin APIs with zero boilerplate and full TypeScript support (`liquid.admin.users.*`, `liquid.admin.oauth.*`, `liquid.admin.roles.*`, `liquid.admin.system.*`).

:::

<details>
<summary>
### Access Provisioning
<br/>
Add or remove scopes in user profiles.
</summary>

#### Authentication

Requires delegated authentication.

#### Scope

`admin:profile:access:write` (or) role = `super_admin`

#### Before You Start

Read more about access control [here](/Understanding-Access-Control-and-Integrating-with-Other-Microservices).

#### URL

**POST /user/admin-api/access**

#### Request Body

| Parameter  | Type                      | Description                                                                                                                            | Required / Optional |
| ---------- | ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | ------------------- |
| targets    | array                     | Array of user IDs.                                                                                                                     | Required            |
| targetType | enum(`user`, `client`)    | Type of target.                                                                                                                        | Required            |
| scope      | array                     | Array of scope names. See full list [here](https://github.com/shrihari-prakash/liquid/blob/main/src/service/scope-manager/scopes.json) | Required            |
| operation  | enum(`set`, `add`, `del`) | Specifies the type of modification.                                                                                                    | Required            |

#### Request Sample (JSON)

```json
{
  "targets": ["507f1f77bcf86cd799439011"],
  "targetType": "user",
  "scope": ["admin:profile:read", "admin:profile:write"],
  "operation": "set"
}
```

#### Response Parameters

| Parameter | Type    | Description |
| --------- | ------- | ----------- |
| ok        | integer | 0 or 1      |

#### Response Sample

```json
{
  "ok": 1
}
```

</details>

<details>
<summary>
### Create Users
<br/>
Creates users using a given array of user details.
</summary>

#### Authentication

Requires delegated authentication.

#### Scope

`admin:profile:create:write`

#### URL

**POST /user/admin-api/create**

#### Request Body (Array Skeleton)

| Parameter        | Type   | Description                                                                                          | Required / Optional |
| ---------------- | ------ | ---------------------------------------------------------------------------------------------------- | ------------------- |
| username         | string | Username for the user. Contains text, numbers and \_ and at least 8 letters                          | Required            |
| firstName        | string | First name of the user.                                                                              | Required            |
| lastName         | string | Last name of the user.                                                                               | Required            |
| email            | string | Email address of the user.                                                                           | Required            |
| password         | string | Password for the user.                                                                               | Required            |
| role             | string | Role of the user. Target role be ranked less than the user calling the API or must be a super admin. | Optional            |
| phoneCountryCode | string | Valid country code.                                                                                  | Optional            |
| phone            | string | Phone number of the user.                                                                            | Optional            |

#### Request Sample (JSON)

```json
[
  {
    "username": "john_doe",
    "firstName": "John",
    "lastName": "Doe",
    "role": "user",
    "phoneCountryCode": "+00",
    "phone": "0000000000",
    "email": "user@example.com",
    "password": "$uper&ecurePassw0rd"
  }
]
```

#### Response Parameters

| Parameter     | Type    | Description              |
| ------------- | ------- | ------------------------ |
| ok            | integer | 0 or 1                   |
| insertedCount | integer | Number of users created. |

#### Response Sample

```json
{
  "ok": 1,
  "insertedCount": 1
}
```

</details>

<details>
<summary>
### Create Application
<br/>
Creates an application client.
</summary>

#### Authentication

Requires delegated authentication.

#### Scope

- `admin:system:internal-client:write`
- `admin:system:external-client:write`

#### URL

**POST /client/admin-api/create**

#### Request Body (Array Skeleton)

| Parameter    | Type                                                                         | Description                              | Required / Optional |
| ------------ | ---------------------------------------------------------------------------- | ---------------------------------------- | ------------------- |
| id           | string                                                                       | ID of the client.                        | Required            |
| grants       | array[enum(client_credentials, authorization_code, refresh_token, password)] | Grants allowed for the client            | Required            |
| redirectUris | array                                                                        | Redirect URIs authorized for the client. | Required            |
| isPublic     | boolean                                                                      | Set to `true` for public clients (SPAs/Mobile apps). Defaults to `false`. | Optional |
| secret       | string                                                                       | The client secret. Required if `isPublic` is `false` or omitted. | Required for confidential clients |
| role         | enum(internal_client, external_client)                                       | Role of the client.                      | Required            |
| scope        | array                                                                        | Array of scope                           | Required            |
| displayName  | string                                                                       | Display name of the client.              | Required            |

#### Request Sample (JSON)

```json
[
  {
    "id": "external_client",
    "grants": ["client_credentials"],
    "redirectUris": ["https://redirect.uri"],
    "isPublic": false,
    "secret": "super-secure-client-secret",
    "role": "external_client",
    "scope": ["client:profile:read", "client:social:all"],
    "displayName": "My External Client"
  }
]
```

#### Response Parameters

| Parameter | Type    | Description |
| --------- | ------- | ----------- |
| ok        | integer | 0 or 1      |

#### Response Sample

```json
{
  "ok": 1
}
```

</details>

<details>
<summary>
### Update Application
<br/>
Updates an application client.
</summary>

#### Authentication

Requires delegated authentication.

#### Scope

- `admin:system:internal-client:write`
- `admin:system:external-client:write`

#### URL

**PATCH /client/admin-api/update**

#### Request Body

| Parameter    | Type                                                                         | Description                              | Required / Optional |
| ------------ | ---------------------------------------------------------------------------- | ---------------------------------------- | ------------------- |
| target       | string                                                                       | DBID of the client.                      | Required            |
| id           | string                                                                       | ID of the client.                        | Required            |
| grants       | array[enum(client_credentials, authorization_code, refresh_token, password)] | Grants allowed for the client            | Required            |
| redirectUris | array                                                                        | Redirect URIs authorized for the client. | Required            |
| secret       | string                                                                       | The client secret.                       | Required            |
| role         | enum(internal_client, external_client)                                       | Role of the client.                      | Required            |
| scope        | array                                                                        | Array of scope                           | Required            |
| displayName  | string                                                                       | Display name of the client.              | Required            |

#### Request Sample (JSON)

```json
{
  "target: "507f1f77bcf86cd799439011"
  "id": "external_client",
  "grants": ["client_credentials"],
  "redirectUris": ["https://redirect.uri"],
  "secret": "super-secure-client-secret",
  "role": "external_client",
  "scope": ["client:profile:read", "client:social:all"],
  "displayName": "My External Client"
}
```

#### Response Parameters

| Parameter | Type    | Description |
| --------- | ------- | ----------- |
| ok        | integer | 0 or 1      |

#### Response Sample

```json
{
  "ok": 1
}
```

</details>

<details>
<summary>
### Delete Application
<br/>
Deletes an application client.
</summary>

#### Authentication

Requires delegated authentication.

#### Scope

- `admin:system:internal-client:delete`
- `admin:system:external-client:delete`

#### URL

**DELETE /client/admin-api/delete**

#### Request Body

| Parameter | Type   | Description         | Required / Optional |
| --------- | ------ | ------------------- | ------------------- |
| target    | string | DBID of the client. | Required            |

#### Request Sample (JSON)

```json
{
  "target": "507f1f77bcf86cd799439011"
}
```

#### Response Parameters

| Parameter | Type    | Description |
| --------- | ------- | ----------- |
| ok        | integer | 0 or 1      |

#### Response Sample

```json
{
  "ok": 1
}
```

</details>

<details>
<summary>
### List Applications
<br/>
List applications/clients in the system.
</summary>

#### Authentication

Requires delegated authentication.

#### Scope

`admin:system:client:read`

#### URL

**GET /client/admin-api/list**

#### Query Parameters

| Parameter | Type    | Description                                      | Required / Optional |
| --------- | ------- | ------------------------------------------------ | ------------------- |
| limit     | integer | Records per page                                 | Optional            |
| offset    | integer | `_id` field of last record in the previous page. | Optional            |

#### Response Data Parameters

| Parameter    | Type  | Description            |
| ------------ | ----- | ---------------------- |
| applications | array | Array of applications. |

#### Response Sample

```json
{
  "ok": 1,
  "data": [
    {
      "id": "external_client",
      "grants": ["client_credentials"],
      "redirectUris": ["https://redirect.uri"],
      "secret": "super-secure-client-secret",
      "role": "external_client",
      "scope": ["client:profile:read", "client:social:all"],
      "displayName": "My External Client"
    }
  ]
}
```

</details>

<details>
<summary>
### List Roles
<br/>
Retrieves a list of roles available in the system.
</summary>

#### Authentication

Requires delegated authentication.

#### Scope

`delegated:roles:read`

#### URL

**GET /roles/list**

#### Response Parameters

| Parameter | Type  | Description            |
| --------- | ----- | ---------------------- |
| roles     | array | Array of role objects. |

#### Response Sample

```json
{
  "roles": [
    {
      "id": "role1",
      "displayName": "Role 1",
      "ranking": 1,
      "description": "This is a description"
      "system": true
    },
    {
      "id": "role2",
      "displayName": "Role 2",
      "ranking": 2,
      "description": "This is another description"
      "system": true
    }
  ]
}
```

#### Error Responses

| Error Code    | Description                        |
| ------------- | ---------------------------------- |
| InternalError | An internal server error occurred. |

#### Error Response Sample

**InternalError**

```json
{
  "error": "Internal server error"
}
```

</details>

<details>
<summary>
### Create Role
<br/>
Creates a new role in the system.
</summary>

#### Authentication

Requires delegated authentication.

#### Scope

`admin:roles:write`

#### URL

**POST /roles/admin-api/create**

#### Request Body

| Parameter   | Type   | Description                                                                                                            | Required / Optional |
| ----------- | ------ | ---------------------------------------------------------------------------------------------------------------------- | ------------------- |
| id          | string | Unique identifier for the role. Must be alphanumeric and can include underscores. Length between 1 and 128 characters. | Required            |
| displayName | string | Display name for the role. Length between 1 and 128 characters.                                                        | Required            |
| ranking     | number | Ranking for the role. Must be an integer greater than or equal to 1. Lower the number, higher the ranking              | Required            |
| description | string | Optional description for the role. Length between 1 and 512 characters.                                                | Optional            |

#### Request Sample (JSON)

```json
{
  "id": "example_role",
  "displayName": "Example Role",
  "ranking": 1,
  "description": "This is an example role."
}
```

#### Response Parameters

| Parameter | Type   | Description             |
| --------- | ------ | ----------------------- |
| role      | object | The newly created role. |

#### Response Sample

```json
{
  "role": {
    "id": "example_role",
    "displayName": "Example Role",
    "ranking": 1,
    "description": "This is an example role."
  }
}
```

#### Error Responses

| Error Code        | Description                        |
| ----------------- | ---------------------------------- |
| DuplicateResource | The role ID already exists.        |
| InternalError     | An internal server error occurred. |

#### Error Response Samples

**DuplicateResource**

```json
{
  "error": "Resource already exists."
}
```

**InternalError**

```json
{
  "error": "An internal server error occurred."
}
```

</details>

<details>
<summary>
### Update Role
<br/>
Updates an existing role with the provided details.
</summary>

#### Authentication

Requires delegated authentication.

#### Scope

`admin:roles:write`

#### URL

**PATCH /roles/admin-api/update**

#### Request Body

| Parameter   | Type   | Description                                                                                                        | Required / Optional |
| ----------- | ------ | ------------------------------------------------------------------------------------------------------------------ | ------------------- |
| target      | string | The ID of the role to update.                                                                                      | Required            |
| displayName | string | The new display name for the role. Length between 1 and 128 characters.                                            | Optional            |
| ranking     | number | The new ranking for the role. Must be an integer greater than or equal to 1. Lower the number, higher the ranking. | Optional            |
| description | string | The new description for the role. Length between 1 and 512 characters.                                             | Optional            |

#### Request Sample (JSON)

```json
{
  "target": "example_role",
  "displayName": "Updated Role",
  "ranking": 2,
  "description": "This is an updated description for the role."
}
```

#### Response Parameters

| Parameter | Type   | Description             |
| --------- | ------ | ----------------------- |
| role      | object | The updated role object |

#### Response Sample

```json
{
  "role": {
    "id": "example_role",
    "displayName": "Updated Role",
    "ranking": 2,
    "description": "This is an updated description for the role."
  }
}
```

#### Error Responses

| Error Code       | Description                        |
| ---------------- | ---------------------------------- |
| SystemRoleUpdate | System roles cannot be updated.    |
| NotFound         | Role not found.                    |
| InternalError    | An internal server error occurred. |

#### Error Response Samples

**SystemRoleUpdate**

```json
{
  "message": "System roles cannot be updated."
}
```

**NotFound**

```json
{
  "message": "Role not found."
}
```

**InternalError**

```json
{
  "message": "Internal server error."
}
```

</details>

<details>
<summary>
### Delete Role
<br/>
Deletes a user role.
</summary>

#### Authentication

Requires delegated authentication.

#### Scope

`admin:roles:delete`

#### URL

**DELETE /roles/admin-api/delete**

#### Request Body

| Parameter | Type   | Description                   | Required / Optional |
| --------- | ------ | ----------------------------- | ------------------- |
| target    | string | The ID of the role to delete. | Required            |

#### Request Sample (JSON)

```json
{
  "target": "roleId"
}
```

#### Response Parameters

| Parameter | Type    | Description |
| --------- | ------- | ----------- |
| ok        | integer | 0 or 1      |

#### Response Sample

```json
{
  "ok": 1
}
```

#### Error Responses

| Error Code       | Description                                      |
| ---------------- | ------------------------------------------------ |
| SystemRoleDelete | The role is a system role and cannot be deleted. |
| InternalError    | An internal server error occurred.               |

#### Error Response Samples

**SystemRoleDelete**

```json
{
  "error": "The role is a system role and cannot be deleted."
}
```

**InternalError**

```json
{
  "error": "An internal server error occurred."
}
```

</details>

<details>
<summary>
### List Users
<br/>
List users in the system.
</summary>

#### Authentication

Requires delegated authentication.

#### Scope

`admin:profile:read`

#### URL

**GET /user/admin-api/list**

#### Query Parameters

| Parameter | Type    | Description                                      | Required / Optional |
| --------- | ------- | ------------------------------------------------ | ------------------- |
| limit     | integer | Records per page                                 | Optional            |
| offset    | integer | `_id` field of last record in the previous page. | Optional            |

#### Response Data Parameters

| Parameter | Type  | Description     |
| --------- | ----- | --------------- |
| users     | array | Array of users. |

#### Response Sample

```json
{
  "ok": 1,
  "data": {
    "users": [
      {
        "_id": "507f1f77bcf86cd799439011",
        "firstName": "John",
        "middleName": null,
        "lastName": "Doe",
        "gender": "male",
        "username": "john_doe",
        "role": "user",
        "bio": "Grab a straw, because you suck.",
        "designation": "Software Engineer",
        "profilePictureUrl": "https://image.com/url",
        "pronouns": "he/him",
        "verified": true,
        "verifiedDate": "2023-09-09T13:45:52.505Z",
        "customLink": "https://custom.link",
        "followingCount": 250,
        "followerCount": 1058,
        "isPrivate": true,
        "isSubscribed": true,
        "subscriptionTier": "basic",
        "subscriptionExpiry": "2023-09-09T13:45:52.505Z",
        "isBanned": false,
        "isRestricted": false,
        "email": "john.doe@example.com",
        "phone": "0000000000",
        "customData": {}
      }
    ]
  }
}
```

</details>

<details>
<summary>
### Get User Info
<br/>
Get information about a user from their ID.
</summary>

#### Authentication

Requires delegated authentication.

#### Scope

`admin:profile:read`

#### URL

**POST /user/admin-api/retrieve-user-info**

#### Request Body

| Parameter | Type                                  | Description                 | Required / Optional |
| --------- | ------------------------------------- | --------------------------- | ------------------- |
| targets   | string                                | Array of user IDs or emails | Required            |
| field     | boolean (\_id, email, sanitizedEmail) |                             | Optional            |

#### Response Data Parameters

| Parameter | Type  | Description     |
| --------- | ----- | --------------- |
| users     | array | Array of users. |

#### Response Sample

```json
{
  "ok": 1,
  "data": {
    "users": [
      {
        "_id": "507f1f77bcf86cd799439011",
        "firstName": "John",
        "middleName": null,
        "lastName": "Doe",
        "gender": "male",
        "username": "john_doe",
        "role": "user",
        "bio": "Grab a straw, because you suck.",
        "designation": "Software Engineer",
        "profilePictureUrl": "https://image.com/url",
        "pronouns": "he/him",
        "verified": true,
        "verifiedDate": "2023-09-09T13:45:52.505Z",
        "customLink": "https://custom.link",
        "followingCount": 250,
        "followerCount": 1058,
        "isPrivate": true,
        "isSubscribed": true,
        "subscriptionTier": "basic",
        "subscriptionExpiry": "2023-09-09T13:45:52.505Z",
        "isBanned": false,
        "isRestricted": false,
        "email": "john.doe@example.com",
        "phone": "0000000000",
        "customData": {}
      }
    ]
  }
}
```

</details>

<details>
<summary>
### Update User Info
<br/>
Updates a user's profile details.
</summary>

#### Authentication

Requires delegated authentication.

#### Scope

- `admin:profile:write`
- `admin:profile:sensitive:extreme:write`
- `admin:profile:sensitive:high:write`
- `admin:profile:sensitive:medium:write`
- `admin:profile:sensitive:low:write`

#### Before You Start

Read about editing users [here](/fields-and-attributes/All-Fields#updating-fields)

#### URL

**PATCH /user/admin-api/update**

#### Request Body

| Parameter        | Type   | Description                                                                 | Required / Optional |
| ---------------- | ------ | --------------------------------------------------------------------------- | ------------------- |
| target           | string | `_id` of the user.                                                          | Optional            |
| username         | string | Username for the user. Contains text, numbers and \_ and at least 8 letters | Optional            |
| firstName        | string | First name of the user.                                                     | Optional            |
| lastName         | string | Last name of the user.                                                      | Optional            |
| email            | string | Email address of the user.                                                  | Optional            |
| password         | string | Password for the user.                                                      | Optional            |
| role             | string | Role of the user.                                                           | Optional            |
| phoneCountryCode | string | Valid country code.                                                         | Optional            |
| phone            | string | Phone number of the user.                                                   | Optional            |

#### Request Sample (JSON)

```json
{
  "target": "507f1f77bcf86cd799439011",
  "username": "john_doe",
  "firstName": "John",
  "lastName": "Doe",
  "role": "user",
  "phoneCountryCode": "+00",
  "phone": "0000000000",
  "email": "user@example.com",
  "password": "$uper&ecurePassw0rd"
}
```

#### Response Parameters

| Parameter | Type    | Description |
| --------- | ------- | ----------- |
| ok        | integer | 0 or 1      |

#### Response Sample

```json
{
  "ok": 1
}
```

</details>

<details>
<summary>
### Delete User Account
<br/>
Deletes a target user's account (soft-delete by default, or permanent delete when configured or `permanent: true` is passed). Enforces role hierarchy and revokes the target user's active tokens.
</summary>

#### Authentication

Requires delegated authentication.

#### Scope

`admin:profile:write`

#### URL

**DELETE /user/admin-api/delete**

#### Body Parameters

| Parameter | Type    | Required | Description                                                                                 |
| --------- | ------- | -------- | ------------------------------------------------------------------------------------------- |
| target    | string  | Yes      | ObjectId of the user to delete.                                                             |
| permanent | boolean | No       | Overrides `user.account-deletion.permanent-delete` to immediately hard-delete the account.  |

#### Request Sample

```json
{
  "target": "507f1f77bcf86cd799439011",
  "permanent": false
}
```

#### Response Sample

```json
{
  "ok": 1,
  "data": {
    "permanent": false
  }
}
```

</details>

<details>
<summary>
### Permanently Delete User Account
<br/>
Immediately and permanently deletes a target user's account and all associated records in a transaction, regardless of `user.account-deletion.permanent-delete`. Enforces role hierarchy.
</summary>

#### Authentication

Requires delegated authentication.

#### Scope

`admin:profile:write`

#### URL

**DELETE /user/admin-api/permanent-delete**

#### Body Parameters

| Parameter | Type   | Required | Description                    |
| --------- | ------ | -------- | ------------------------------ |
| target    | string | Yes      | ObjectId of the user to delete |

#### Request Sample

```json
{
  "target": "507f1f77bcf86cd799439011"
}
```

#### Response Sample

```json
{
  "ok": 1,
  "data": {
    "permanent": true
  }
}
```

</details>

<details>
<summary>
### Check Permanently Deleted User Status
<br/>
Checks whether one or more user IDs have been permanently deleted (`GET /user/admin-api/deleted-status/:userId`, `GET /user/admin-api/deleted-status?userId=...`, or bulk `POST /user/admin-api/deleted-status`).
</summary>

#### Authentication

Requires delegated authentication.

#### Scope

`admin:profile:read`

#### URL

**GET /user/admin-api/deleted-status/:userId** or **POST /user/admin-api/deleted-status**

#### Body Parameters (POST bulk lookup)

| Parameter | Type     | Required | Description                                |
| --------- | -------- | -------- | ------------------------------------------ |
| targets   | string[] | Yes      | Array of user ObjectIds (1–100) to check.  |

#### Response Sample

```json
{
  "ok": 1,
  "data": {
    "permanentlyDeleted": true,
    "deletedAt": "2026-12-14T18:00:00.000Z"
  }
}
```

</details>

<details>
<summary>
### Update User Custom Data
<br/>
Updates a user's custom data.
</summary>

#### Authentication

Requires delegated authentication.

#### Scope

`admin:profile:custom-data:write`

#### Before You Start

Read about custom data [here](/fields-and-attributes/Custom-Data)

#### URL

**PUT /user/admin-api/custom-data**

#### Request Body

| Parameter  | Type   | Description        | Required / Optional |
| ---------- | ------ | ------------------ | ------------------- |
| target     | string | `_id` of the user. | Required            |
| customData | object | JSON data object   | Required            |

#### Request Sample (JSON)

```json
{
  "target": "507f1f77bcf86cd799439011",
  "customData": {
    "themePreference": "dark",
    "nestedKey": {
      "integer": 1
    }
  }
}
```

#### Response Parameters

| Parameter | Type    | Description |
| --------- | ------- | ----------- |
| ok        | integer | 0 or 1      |

#### Response Sample

```json
{
  "ok": 1
}
```

</details>

<details>
<summary>
### Get Editable Fields
<br/>
Get the field names you can edit while using **PATCH /user/admin-api/user**.
</summary>

#### Authentication

Requires delegated authentication.

#### Scope

`admin:configuration:read`

#### URL

**POST /user/admin-api/create**

#### Request Body

| Parameter      | Type  | Description                                            |
| -------------- | ----- | ------------------------------------------------------ |
| editableFields | array | Array of fields that are editable by the current user. |

#### Response Sample

```json
{
  "data": {
    "editableFields": ["string"]
  }
}
```

</details>

<details>
<summary>
### Ban User
<br/>
Suspend a user from logging into Liquid.
</summary>

#### Authentication

Requires delegated authentication.

#### Scope

`admin:profile:ban:write`

#### URL

**POST /user/admin-api/ban**

#### Request Body

| Parameter | Type    | Description                                 |
| --------- | ------- | ------------------------------------------- |
| target    | array   | `_id` of the user to be banned or unbanned. |
| state     | boolean | Ban status.                                 |

#### Request Sample

```json
{
  "target": "507f1f77bcf86cd799439011",
  "state": true
}
```

#### Response Sample

```json
{
  "ok": 1
}
```

</details>

<details>
<summary>
### Restrict User
<br/>
Marks a user as restricted.
</summary>

#### Authentication

Requires delegated authentication.

#### Scope

`admin:profile:restrict:write`

#### URL

**POST /user/admin-api/restrict**

#### Request Body

| Parameter | Type    | Description                                         |
| --------- | ------- | --------------------------------------------------- |
| target    | array   | `_id` of the user to be restricted or unrestricted. |
| state     | boolean | Ban status.                                         |

#### Request Sample

```json
{
  "target": "507f1f77bcf86cd799439011",
  "state": true
}
```

#### Response Sample

```json
{
  "ok": 1
}
```

</details>

<details>
<summary>
### Verify User
<br/>
Marks a user as verified.
</summary>

#### Authentication

Requires delegated authentication.

#### Scope

`admin:profile:verifications:write`

#### URL

**POST /user/admin-api/verify**

#### Request Body

| Parameter | Type    | Description                                     |
| --------- | ------- | ----------------------------------------------- |
| target    | array   | `_id` of the user to be verified or unverified. |
| state     | boolean | Ban status.                                     |

#### Request Sample

```json
{
  "target": "507f1f77bcf86cd799439011",
  "state": true
}
```

#### Response Sample

```json
{
  "ok": 1
}
```

</details>

<details>
<summary>
### Update User Credits
<br/>
Update credits of a user. Credits are usually similar to virtual money that you can use for controlling paid features. You can also use this as a reward points system.
</summary>

#### Authentication

Requires delegated authentication.

#### Scope

`admin:profile:credits:write`

#### Special Instructions

- Adjust the number of credits that a user has while signing up using the option `user.account-creation.initial-credit-count`.

#### URL

**POST /user/admin-api/credits**

#### Request Body

| Parameter | Type                                  | Description                                     |
| --------- | ------------------------------------- | ----------------------------------------------- |
| target    | array                                 | `_id` of the user to be verified or unverified. |
| type      | enum(`increment`, `decrement`, `set`) | Operation to be performed on the credit value.  |

#### Request Sample

```json
{
  "target": "6291396efe7079829e49b723",
  "operation": "increment",
  "value": 50
}
```

#### Response Sample

```json
{
  "ok": 1
}
```

</details>

<details>
<summary>
### Get Invite Codes
<br/>
Retrieves invite codes for a user.
</summary>

#### Authentication

Requires a delegated authentication

#### Scope

`admin:social:invite-code:read`

#### URL

**GET /user/admin-api/invite-codes**

#### Before You Start

Read more about the Invite-Only system [here](/features/Invite-Only-Mode).

#### Query Parameters

| Parameter | Type  | Description                                                                                          |
| --------- | ----- | ---------------------------------------------------------------------------------------------------- |
| target    | array | Array of invite codes. Absence of `targetId` parameter in objects means the invite code is not used. |

#### Response Sample

```json
{
  "ok": 1,
  "data": {
    "inviteCodes": [
      {
        "code": "GU-2526-1687389089010",
        "createdAt": "2023-06-21T16:31:29.012Z",
        "updatedAt": "2023-09-06T15:07:42.794Z",
        "targetId": "64f895bec011931326757de6"
      },
      {
        "code": "IE-2949-1687895089010",
        "createdAt": "2023-06-21T16:31:29.012Z",
        "updatedAt": "2023-06-21T16:31:29.012Z"
      },
      {
        "code": "RN-9486-1687365089009",
        "createdAt": "2023-06-21T16:31:29.012Z",
        "updatedAt": "2023-06-22T16:48:48.622Z"
      },
      {
        "code": "AX-4751-1687286989010",
        "createdAt": "2023-06-21T16:31:29.012Z",
        "updatedAt": "2023-06-21T16:31:29.012Z"
      },
      {
        "code": "PJ-5631-1689673089010",
        "createdAt": "2023-06-21T16:31:29.012Z",
        "updatedAt": "2023-06-21T16:31:29.012Z"
      }
    ]
  }
}
```

</details>

<details>
<summary>
### Manage Subscription
<br/>
Activate, deactivate or modify a user's subscription.
</summary>

#### Authentication

Requires delegated authentication.

#### Scope

`admin:profile:subscriptions:write` or role = `super_admin`

#### URL

**POST /user/admin-api/subscription**

#### Request Body

| Parameter              | Type              | Description                                | Required / Optional    |
| ---------------------- | ----------------- | ------------------------------------------ | ---------------------- |
| target                 | string            | User ID of the target user                 | Required               |
| state                  | boolean           | Whether the subscription is active         | Required               |
| expiry                 | string (ISO date) | Expiration date for the subscription       | Required if state=true |
| tier                   | string            | The subscription tier (from configuration) | Optional               |
| subscriptionIdentifier | string or number  | External identifier for the subscription   | Optional               |

#### Request Sample

```json
{
  "target": "507f1f77bcf86cd799439011",
  "state": true,
  "expiry": "2026-07-28T00:00:00.000Z",
  "tier": "premium",
  "subscriptionIdentifier": "subscription_12345"
}
```

#### Response Sample

```json
{
  "ok": 1
}
```

</details>

<details>
<summary>
### Cancel Subscription
<br/>
Cancel or revoke cancellation of a user's subscription.
</summary>

#### Authentication

Requires delegated authentication.

#### Scope

`admin:profile:subscriptions:write` or role = `super_admin`

#### URL

**POST /user/admin-api/subscription-cancel**

#### Request Body

| Parameter | Type    | Description                           | Required / Optional |
| --------- | ------- | ------------------------------------- | ------------------- |
| target    | string  | User ID of the target user            | Required            |
| cancelled | boolean | Whether the subscription is cancelled | Required            |

#### Request Sample

```json
{
  "target": "507f1f77bcf86cd799439011",
  "cancelled": true
}
```

#### Response Sample

```json
{
  "ok": 1
}
```

</details>

<details>
<summary>
### Get Subscription Tiers
<br/>
Retrieve the list of available subscription tiers.
</summary>

#### Authentication

Requires delegated authentication.

#### Scope

`admin:profile:subscriptions:read` or role = `super_admin`

#### URL

**GET /user/admin-api/subscription-tiers**

#### Response Sample

```json
{
  "ok": 1,
  "data": {
    "subscriptionTiers": [
      {
        "name": "basic",
        "isBaseTier": true
      },
      {
        "name": "premium",
        "isBaseTier": false
      },
      {
        "name": "enterprise",
        "isBaseTier": false
      }
    ]
  }
}
```

</details>

<details>
<summary>
### Search Users
<br/>
Returns a list of users for a search query
</summary>

#### Authentication

Requires delegated authentication.

#### Scope

`admin:profile:search`

#### URL

**POST /user/admin-api/search**

#### Request Body

| Parameter | Type             | Description                                                                                                   | Required / Optional |
| --------- | ---------------- | ------------------------------------------------------------------------------------------------------------- | ------------------- |
| query     | string or object | Search query. Can be a simple text (freestyle search) or a MongoDB query object (e.g. `{ "role": "admin" }`). | Required            |

#### Supported Operators

The following MongoDB operators are supported in object queries:

- **Comparison**: `$eq`, `$gt`, `$gte`, `$lt`, `$lte`, `$ne`, `$in`, `$nin`
- **Logical**: `$or`, `$and`, `$not`
- **Element**: `$exists`
- **Evaluation**: `$regex`, `$options`

#### Request Sample (Simple String)

```json
{
  "query": "rick"
}
```

#### Request Sample (Query Objects)

```json
{
  "query": {
    "$or": [{ "role": "admin" }, { "role": "moderator" }],
    "username": { "$regex": "^john", "$options": "i" }
  }
}
```

#### Response Data Parameters

| Parameter | Type  | Description     |
| --------- | ----- | --------------- |
| results   | array | Array of users. |

#### Response Sample

```json
{
  "ok": 1,
  "data": {
    "results": [
      {
        "_id": "507f1f77bcf86cd799439011",
        "firstName": "Rick",
        "lastName": "Asthley",
        "username": "rick_asthley",
        "role": "user",
        "email": "rick@example.com"
      }
    ]
  }
}
```

</details>

<details>
<summary>
### List User Passkeys
<br/>
Retrieves all passkeys registered for a target user account.
</summary>

#### Authentication

Requires delegated authentication. Requires `passkey.enabled` to be `true`.

#### Scope

`admin:profile:passkey:read` (or) role = `super_admin`

#### URL

**GET /user/admin-api/passkeys**

#### Query Parameters

| Parameter | Type   | Description              | Required / Optional |
| --------- | ------ | ------------------------ | ------------------- |
| target    | string | User ID of the account.  | Required            |

#### Response Sample

```json
{
  "ok": 1,
  "data": {
    "passkeys": [
      {
        "_id": "66a1f2b3c4d5e6f7a8b9c0d1",
        "name": "MacBook Touch ID",
        "deviceType": "multiDevice",
        "backedUp": true,
        "transports": ["internal", "hybrid"],
        "lastUsedAt": "2026-12-11T10:15:00.000Z",
        "createdAt": "2026-12-10T09:00:00.000Z"
      }
    ]
  }
}
```

</details>

<details>
<summary>
### Revoke User Passkey
<br/>
Removes a passkey belonging to a target user account (for account recovery or device revocation).
</summary>

#### Authentication

Requires delegated authentication. Requires `passkey.enabled` to be `true`.

#### Scope

`admin:profile:passkey:write` (or) role = `super_admin`

#### Special Instructions

Requires the acting admin's role rank to be sufficient for the target user's role (or `super_admin`).

#### URL

**DELETE /user/admin-api/passkeys/:passkeyId**

#### Path Parameters

| Parameter | Type   | Description            | Required / Optional |
| --------- | ------ | ---------------------- | ------------------- |
| passkeyId | string | ID of the passkey.     | Required            |

#### Response Sample

```json
{
  "ok": 1,
  "data": {
    "deleted": true
  }
}
```

#### Error Responses

| HTTP Status | Description |
| ----------- | ----------- |
| 401 | Insufficient privileges or role rank too low. |
| 404 | Passkey not found. |

</details>
